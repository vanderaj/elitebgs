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

// EDDB shut down, and the API and listener no longer use eddb_id. Remove the field
// and its index from the current-state collections. History collections never had it.
//
// Idempotent and batched (by _id), so it can run while the listener is writing and
// can be re-run after an interruption. There is no down: the values were EDDB ids
// that can no longer be looked up, and the listener stored null for new records.
//
//   node migrations/20261220-drop-eddb-id.ts --dry-run   # count only
//   node migrations/20261220-drop-eddb-id.ts             # apply
//
// Uses MONGO_URL / MONGO_USER / MONGO_PASSWORD from the backend's config.

import type { Db, ObjectId } from 'mongodb'

import { type Log, runFromCommandLine } from './cli.ts'

export const COLLECTIONS = ['ebgssystemv5', 'ebgsfactionv5', 'ebgsstationv5']
const FIELD = 'eddb_id'
const BATCH = 2000

interface Report {
  matched: number
  modified: number
  droppedIndexes: string[]
}

export async function up(
  db: Db,
  {
    collections = COLLECTIONS,
    dryRun = false,
    log = console.log,
  }: { collections?: string[]; dryRun?: boolean; log?: Log } = {},
): Promise<Record<string, Report>> {
  const report: Record<string, Report> = {}
  for (const name of collections) {
    const coll = db.collection(name)
    const filter = { [FIELD]: { $exists: true } }
    const matched = await coll.countDocuments(filter)
    const result: Report = { matched, modified: 0, droppedIndexes: [] }
    report[name] = result
    const indexes = (await coll.indexes().catch(() => []))
      .filter((i) => FIELD in i.key)
      .map((i) => i.name)
      .filter((indexName) => indexName !== undefined)
    log(`${name}: ${String(matched)} documents with ${FIELD}, indexes ${JSON.stringify(indexes)}`)
    if (dryRun) continue

    // Drop the index first, so the $unset writes don't have to maintain it.
    for (const index of indexes) {
      await coll.dropIndex(index)
      result.droppedIndexes.push(index)
    }

    let lastId: ObjectId | null = null
    for (;;) {
      const idFilter: Record<string, unknown> = lastId ? { ...filter, _id: { $gt: lastId } } : filter
      const ids = await coll
        .find(idFilter, { projection: { _id: 1 } })
        .sort({ _id: 1 })
        .limit(BATCH)
        .map((d) => d._id)
        .toArray()
      if (ids.length === 0) break
      const res = await coll.updateMany({ _id: { $in: ids } }, { $unset: { [FIELD]: '' } })
      result.modified += res.modifiedCount
      lastId = ids.at(-1) ?? null
      log(`${name}: ${String(result.modified)}/${String(matched)}`)
    }
  }
  return report
}

if (import.meta.main) {
  void runFromCommandLine(up)
}
