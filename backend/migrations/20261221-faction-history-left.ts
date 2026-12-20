/*
 * Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// Faction history entries used to carry every system the faction was in (`systems`). That
// list made up 99% of the collection (40 GB of 40 GB in a seeded database) and broke the
// API for large factions: a 10-day window for The Dukes of Mikunn came to 1.5 GB. Its only
// use was to show where a faction had left a system. The listener now writes a `left`
// entry instead when a faction leaves (influence 0, state none, no states, left: true).
//
// This migration:
// 1. creates the indexes it and the API need ({system_id, updated_at} on system history,
//    {faction_id, updated_at} on faction history);
// 2. writes the same `left` entries for the past, from system history: each time a faction
//    drops out of a system's faction list, it left at that update (exactly what the
//    listener now records as it happens);
// 3. removes `systems` from every faction history entry, and its index.
//
// Idempotent and batched, so it can run while the listener is writing and be re-run after
// an interruption: a `left` entry that already exists is not written again. There is no
// down: the lists can be rebuilt from history, but nothing needs them.
//
// Afterwards, reclaim the disk space with `db.runCommand({ compact: 'ebgshistoryfactionv5' })`
// (see docs/ops/seeding.md).
//
//   node migrations/20261221-faction-history-left.ts --dry-run   # count only
//   node migrations/20261221-faction-history-left.ts             # apply
//
// Uses MONGO_URL / MONGO_USER / MONGO_PASSWORD from the backend's config.

import type { Db, Document, ObjectId } from 'mongodb'

import { type Log, runFromCommandLine } from './cli.ts'

export const COLLECTIONS = {
  systemHistory: 'ebgshistorysystemv5',
  factionHistory: 'ebgshistoryfactionv5',
  factions: 'ebgsfactionv5',
}
const BATCH = 2000

type Names = typeof COLLECTIONS

interface FactionRef {
  faction_id?: ObjectId | null
  name: string
  name_lower: string
}

interface SystemHistoryRecord {
  system_id: ObjectId
  system_name: string
  system_name_lower: string
  updated_at: Date
  updated_by: string
  factions?: FactionRef[]
}

interface StepOptions {
  names: Names
  dryRun: boolean
  log: Log
}

/** The `left` entry for a faction that dropped out of a system at system history `record`. */
const leftEntry = (record: SystemHistoryRecord, faction: FactionRef & { faction_id: ObjectId }) => ({
  updated_at: record.updated_at,
  updated_by: record.updated_by,
  system: record.system_name,
  system_lower: record.system_name_lower,
  system_id: record.system_id,
  faction_id: faction.faction_id,
  faction_name: faction.name,
  faction_name_lower: faction.name_lower,
  state: 'none',
  influence: 0,
  happiness: '',
  active_states: [],
  pending_states: [],
  recovering_states: [],
  conflicts: [],
  left: true,
  __v: 0,
})

/** Write the `left` entries the listener would have written, from system history. */
async function writeLeftEntries(
  db: Db,
  { names, dryRun, log }: StepOptions,
): Promise<{ found: number; written: number; skippedUnknownFaction: number }> {
  const factionHistory = db.collection(names.factionHistory)
  // Old system history may lack faction ids: find them by name
  const idsByName = new Map<string, ObjectId | null>()
  const factionId = async (faction: FactionRef): Promise<ObjectId | null | undefined> => {
    if (faction.faction_id) return faction.faction_id
    if (!idsByName.has(faction.name_lower)) {
      const doc = await db
        .collection(names.factions)
        .findOne({ name_lower: faction.name_lower }, { projection: { _id: 1 } })
      idsByName.set(faction.name_lower, doc?._id ?? null)
    }
    return idsByName.get(faction.name_lower)
  }

  const result = { found: 0, written: 0, skippedUnknownFaction: 0 }
  let pending: ReturnType<typeof leftEntry>[] = []
  const flush = async () => {
    if (pending.length === 0) return
    if (!dryRun) {
      // Upsert on the natural key, so a re-run (or the listener) never duplicates an entry
      const res = await factionHistory.bulkWrite(
        pending.map((entry) => ({
          updateOne: {
            filter: {
              faction_id: entry.faction_id,
              system_id: entry.system_id,
              updated_at: entry.updated_at,
              left: true,
            },
            update: { $setOnInsert: entry },
            upsert: true,
          },
        })),
        { ordered: false },
      )
      result.written += res.upsertedCount
    }
    pending = []
    log(`${names.factionHistory}: ${String(result.found)} left entries found, ${String(result.written)} written`)
  }

  // One pass over system history in (system, time) order: compare each update's factions
  // with the previous update's for the same system
  const cursor = db
    .collection<SystemHistoryRecord>(names.systemHistory)
    .find(
      {},
      {
        projection: {
          system_id: 1,
          system_name: 1,
          system_name_lower: 1,
          updated_at: 1,
          updated_by: 1,
          'factions.faction_id': 1,
          'factions.name': 1,
          'factions.name_lower': 1,
        },
      },
    )
    .sort({ system_id: 1, updated_at: 1 })
  let previous: SystemHistoryRecord | null = null
  for await (const record of cursor) {
    if (previous?.system_id.equals(record.system_id)) {
      const present = new Set((record.factions ?? []).map((f) => f.name_lower))
      for (const faction of previous.factions ?? []) {
        if (present.has(faction.name_lower)) continue
        const id = await factionId(faction)
        if (!id) {
          result.skippedUnknownFaction += 1
          continue
        }
        result.found += 1
        pending.push(leftEntry(record, { ...faction, faction_id: id }))
        if (pending.length >= BATCH) await flush()
      }
    }
    previous = record
  }
  await flush()
  return result
}

/** Remove `systems` from faction history, in batches by _id. */
async function dropSystemLists(
  db: Db,
  { names, dryRun, log }: StepOptions,
): Promise<{ matched: number; modified: number; droppedIndexes: string[] }> {
  const coll = db.collection(names.factionHistory)
  const filter = { systems: { $exists: true } }
  const matched = await coll.countDocuments(filter)
  const result = { matched, modified: 0, droppedIndexes: [] as string[] }
  log(`${names.factionHistory}: ${String(matched)} entries with systems`)
  if (dryRun) return result
  // Drop the index first, so the $unset writes don't have to maintain it
  for (const index of (await coll.indexes()).filter((i) => Object.keys(i.key).some((k) => k.startsWith('systems')))) {
    if (index.name === undefined) continue
    await coll.dropIndex(index.name)
    result.droppedIndexes.push(index.name)
  }
  let lastId: ObjectId | null = null
  for (;;) {
    const idFilter: Document = lastId ? { ...filter, _id: { $gt: lastId } } : filter
    const ids = await coll
      .find(idFilter, { projection: { _id: 1 } })
      .sort({ _id: 1 })
      .limit(BATCH)
      .map((d) => d._id)
      .toArray()
    if (ids.length === 0) break
    const res = await coll.updateMany({ _id: { $in: ids } }, { $unset: { systems: '' } })
    result.modified += res.modifiedCount
    lastId = ids.at(-1) ?? null
    log(`${names.factionHistory}: ${String(result.modified)}/${String(matched)} lists removed`)
  }
  return result
}

export async function up(
  db: Db,
  {
    names: overrides = {},
    dryRun = false,
    log = console.log,
  }: { names?: Partial<Names>; dryRun?: boolean; log?: Log } = {},
): Promise<{
  left: Awaited<ReturnType<typeof writeLeftEntries>>
  systems: Awaited<ReturnType<typeof dropSystemLists>>
}> {
  const names = { ...COLLECTIONS, ...overrides }
  if (!dryRun) {
    await db.collection(names.systemHistory).createIndex({ system_id: 1, updated_at: 1 })
    await db.collection(names.factionHistory).createIndex({ faction_id: 1, updated_at: 1 })
  }
  return {
    left: await writeLeftEntries(db, { names, dryRun, log }),
    systems: await dropSystemLists(db, { names, dryRun, log }),
  }
}

if (import.meta.main) {
  void runFromCommandLine(up)
}
