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

// Copy an Elite BGS MongoDB database into an empty, migrated PostgreSQL database.
//
// MongoDB is only read. Each collection is streamed and written in batches, in foreign-key
// order. Along the way:
// - duplicated natural keys (a faction's name, a system's address, a station's market id)
//   keep the record updated most recently; history and references to the others are
//   pointed at it;
// - history whose system, faction or station is missing is skipped, and a station whose
//   system is missing keeps a null system_id;
// - the `left` entries the listener writes when a faction leaves a system are derived from
//   system history where the source lacks them (what MongoDB migration
//   20261221-faction-history-left did);
// - login sessions are not copied: users sign in again.
// Everything skipped or dropped is counted in the report.

import { sql, type Kysely } from 'kysely'
import type { Db, Document } from 'mongodb'

import type { Database, OpenDatabase } from '@elitebgs/db'

import {
  ConversionReport,
  configRow,
  date,
  factionHistoryRow,
  factionRows,
  id,
  stationHistoryRow,
  stationRow,
  systemHistoryRow,
  systemRow,
  tickRow,
  userRow,
  type MongoDoc,
  type Row,
} from './convert.ts'

/** The MongoDB collection each table comes from. */
export const COLLECTIONS = {
  configs: 'configs',
  ticks: 'ticktimesv4',
  users: 'ebgsusers',
  systems: 'ebgssystemv5',
  factions: 'ebgsfactionv5',
  stations: 'ebgsstationv5',
  systemHistory: 'ebgshistorysystemv5',
  factionHistory: 'ebgshistoryfactionv5',
  stationHistory: 'ebgshistorystationv5',
} as const

// jsonb columns get JSON text (pg would send a JS array as a PostgreSQL array)
const JSON_COLUMNS = new Set([
  'name_aliases', 'factions', 'conflicts', 'active_states', 'pending_states', 'recovering_states',
  'all_economies', 'version_software', 'systems', 'stations',
]) // prettier-ignore
// ...except these text[] columns, which share a name with nothing above
const ARRAY_COLUMNS = new Set(['services', 'blacklisted_software', 'whitelisted_software'])

export interface TableReport {
  read: number
  written: number
  /** records dropped because another had the same natural key (and won) */
  duplicates: number
  /** history or presences whose system, faction or station is missing */
  orphans: number
}

export interface CopyReport {
  tables: Record<string, TableReport>
  /** presence lists naming the same system twice (the first was kept) */
  duplicatePresences: number
  /** stations whose system is missing: kept, with system_id null */
  stationsWithoutSystem: number
  /** left entries derived from system history, and those skipped (faction unknown) */
  leftEntries: { derived: number; skippedUnknownFaction: number }
  conversion: ReturnType<ConversionReport['toJSON']>
}

export interface CopyOptions {
  mongo: Db
  target: OpenDatabase
  /** read and convert everything, write nothing */
  dryRun?: boolean
  batchSize?: number
  log?: (message: string) => void
}

const DATA_TABLES = [
  'ticks', 'users', 'systems', 'factions', 'faction_presence', 'stations', 'installations',
  'installation_owner_changes', 'system_history', 'faction_history', 'station_history',
] as const // prettier-ignore

/** Throw unless every data table is empty: the copy never merges into existing data. */
export async function assertEmpty(db: Kysely<Database>): Promise<void> {
  for (const table of DATA_TABLES) {
    const row = await db
      .selectFrom(table)
      .select(sql<number>`1`.as('one'))
      .limit(1)
      .executeTakeFirst()
    if (row) throw new Error(`The target database already has data in ${table}: copy into an empty database`)
  }
}

function toParams(row: Row): Row {
  return Object.fromEntries(
    Object.entries(row).map(([column, value]) => [
      column,
      JSON_COLUMNS.has(column) && !ARRAY_COLUMNS.has(column) ? JSON.stringify(value) : value,
    ]),
  )
}

/** Batches rows for one table and inserts them. */
class Writer {
  readonly #db: Kysely<Database>
  readonly #table: keyof Database
  readonly #dryRun: boolean
  readonly #size: number
  readonly #conflict: string | undefined
  readonly #after: Writer | undefined
  #pending: Row[] = []
  written = 0

  constructor(
    db: Kysely<Database>,
    table: keyof Database,
    options: { dryRun: boolean; size: number; ignoreConflictOn?: string; after?: Writer },
  ) {
    this.#db = db
    this.#table = table
    this.#dryRun = options.dryRun
    this.#size = options.size
    this.#conflict = options.ignoreConflictOn
    this.#after = options.after
  }

  async add(row: Row): Promise<void> {
    this.#pending.push(row)
    if (this.#pending.length >= this.#size) await this.flush()
  }

  async flush(): Promise<void> {
    const rows = this.#pending
    this.#pending = []
    if (rows.length === 0) return
    // Rows that reference another writer's rows go in after those
    await this.#after?.flush()
    if (this.#dryRun) {
      this.written += rows.length
      return
    }
    let query = this.#db.insertInto(this.#table).values(rows.map(toParams))
    if (this.#conflict) {
      const column = this.#conflict
      query = query.onConflict((conflict) => conflict.column(column as never).doNothing())
    }
    const inserted = await query.returning(sql<number>`1`.as('one')).execute()
    this.written += inserted.length
  }
}

/** For each natural key, the id of the record updated last: the one that survives. */
async function winners(
  mongo: Db,
  collection: string,
  key: string,
  normalize: (value: unknown) => string | null,
): Promise<{ keep: Set<string>; replaced: Map<string, string> }> {
  const best = new Map<string, { id: string; time: number }>()
  const all: { id: string; key: string }[] = []
  const cursor = mongo.collection(collection).find({}, { projection: { _id: 1, [key]: 1, updated_at: 1 } })
  for await (const doc of cursor) {
    const docId = id(doc._id)
    const value = normalize(doc[key])
    if (!docId || value === null) continue
    all.push({ id: docId, key: value })
    const time = date(doc.updated_at)?.getTime() ?? 0
    const current = best.get(value)
    // Newest wins; on a tie, the older id (created first)
    if (!current || time > current.time || (time === current.time && docId < current.id)) {
      best.set(value, { id: docId, time })
    }
  }
  const keep = new Set<string>()
  const replaced = new Map<string, string>()
  for (const entry of all) {
    const winner = best.get(entry.key)
    if (!winner) continue
    if (winner.id === entry.id) keep.add(entry.id)
    else replaced.set(entry.id, winner.id)
  }
  return { keep, replaced }
}

const asKey = (value: unknown): string | null =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint' ? String(value) : null
const asDecimalKey = (value: unknown): string | null => {
  const s = asKey(value)?.trim()
  return s && /^\d+$/.test(s) ? BigInt(s).toString() : null
}

/** Copy every collection; returns what was read, written and skipped. */
export async function copyDatabase({
  mongo,
  target,
  dryRun = false,
  batchSize = 1000,
  log = console.log,
}: CopyOptions): Promise<CopyReport> {
  const { db } = target
  if (!dryRun) await assertEmpty(db)
  const conversion = new ConversionReport()
  const tables: Record<string, TableReport> = {}
  const report: CopyReport = {
    tables,
    duplicatePresences: 0,
    stationsWithoutSystem: 0,
    leftEntries: { derived: 0, skippedUnknownFaction: 0 },
    conversion: conversion.toJSON(),
  }
  const table = (name: string): TableReport => (tables[name] ??= { read: 0, written: 0, duplicates: 0, orphans: 0 })
  const writer = (name: keyof Database, options: { ignoreConflictOn?: string; after?: Writer } = {}): Writer =>
    new Writer(db, name, { dryRun, size: batchSize, ...options })
  const stream = (collection: string, sort?: Document) => {
    const cursor = mongo.collection(collection).find({}, { batchSize })
    return sort ? cursor.sort(sort).allowDiskUse(true) : cursor
  }
  const progress = (name: string): void => {
    const t = table(name)
    log(`${name}: ${String(t.read)} read, ${String(t.written)} written`)
  }

  // --- Settings: the source's row replaces the default one
  {
    const doc = await mongo.collection(COLLECTIONS.configs).findOne({})
    const row = doc ? configRow(doc, conversion) : null
    table('configs').read = doc ? 1 : 0
    if (row) {
      if (!dryRun) {
        await db.deleteFrom('configs').execute()
        await db.insertInto('configs').values(toParams(row)).execute()
      }
      table('configs').written = 1
    }
  }

  // --- Ticks and users: duplicates of the unique column are left out
  for (const [name, collection, convert, unique] of [
    ['ticks', COLLECTIONS.ticks, tickRow, 'time'],
    ['users', COLLECTIONS.users, userRow, 'id'],
  ] as const) {
    const out = writer(name, { ignoreConflictOn: unique })
    for await (const doc of stream(collection)) {
      table(name).read += 1
      const row = convert(doc, conversion)
      if (row) await out.add(row)
    }
    await out.flush()
    table(name).written = out.written
    table(name).duplicates = table(name).read - out.written - (conversion.invalid.get(collection) ?? 0)
    progress(name)
  }

  // --- Systems
  const systems = await winners(mongo, COLLECTIONS.systems, 'system_address', asDecimalKey)
  const systemId = (value: unknown): string | null => {
    const raw = id(value)
    if (!raw) return null
    const mapped = systems.replaced.get(raw) ?? raw
    return systems.keep.has(mapped) ? mapped : null
  }
  {
    const out = writer('systems')
    for await (const doc of stream(COLLECTIONS.systems)) {
      table('systems').read += 1
      const row = systemRow(doc, conversion)
      if (!row) continue
      if (!systems.keep.has(row._id as string)) {
        table('systems').duplicates += 1
        continue
      }
      await out.add(row)
    }
    await out.flush()
    table('systems').written = out.written
    progress('systems')
  }

  // --- Factions and their presences
  const factions = await winners(mongo, COLLECTIONS.factions, 'name_lower', asKey)
  const factionId = (value: unknown): string | null => {
    const raw = id(value)
    if (!raw) return null
    const mapped = factions.replaced.get(raw) ?? raw
    return factions.keep.has(mapped) ? mapped : null
  }
  const factionIdsByName = new Map<string, string>()
  {
    const out = writer('factions')
    const presenceOut = writer('faction_presence', { after: out })
    for await (const doc of stream(COLLECTIONS.factions)) {
      table('factions').read += 1
      const rows = factionRows(doc, conversion)
      if (!rows) continue
      if (!factions.keep.has(rows.faction._id as string)) {
        table('factions').duplicates += 1
        continue
      }
      factionIdsByName.set(rows.faction.name_lower as string, rows.faction._id as string)
      await out.add(rows.faction)
      report.duplicatePresences += rows.duplicatePresences
      const presentIn = new Set<string>()
      for (const presence of rows.presences) {
        table('faction_presence').read += 1
        const system = systemId(presence.system_id)
        // A presence in a missing system, or a second one in a merged duplicate system
        if (!system || presentIn.has(system)) {
          table('faction_presence').orphans += 1
          continue
        }
        presentIn.add(system)
        await presenceOut.add({ ...presence, system_id: system })
      }
    }
    // Factions first: presences reference them
    await out.flush()
    await presenceOut.flush()
    table('factions').written = out.written
    table('faction_presence').written = presenceOut.written
    progress('factions')
    progress('faction_presence')
  }

  // --- Stations
  const stations = await winners(mongo, COLLECTIONS.stations, 'market_id', asDecimalKey)
  {
    const out = writer('stations')
    for await (const doc of stream(COLLECTIONS.stations)) {
      table('stations').read += 1
      const row = stationRow(doc, conversion)
      if (!row) continue
      if (!stations.keep.has(row._id as string)) {
        table('stations').duplicates += 1
        continue
      }
      const system = systemId(row.system_id)
      if (row.system_id !== null && !system) report.stationsWithoutSystem += 1
      await out.add({ ...row, system_id: system })
    }
    await out.flush()
    table('stations').written = out.written
    progress('stations')
  }
  const stationId = (value: unknown): string | null => {
    const raw = id(value)
    if (!raw) return null
    const mapped = stations.replaced.get(raw) ?? raw
    return stations.keep.has(mapped) ? mapped : null
  }

  // --- History: references go to the surviving records; history of missing ones is skipped
  const copyHistory = async (
    name: 'system_history' | 'faction_history' | 'station_history',
    collection: string,
    convert: (doc: MongoDoc, report: ConversionReport) => Row | null,
    remap: (row: Row) => Row | null,
    onRow?: (row: Row) => void,
  ): Promise<void> => {
    const out = writer(name)
    for await (const doc of stream(collection)) {
      table(name).read += 1
      const converted = convert(doc, conversion)
      if (!converted) continue
      const row = remap(converted)
      if (!row) {
        table(name).orphans += 1
        continue
      }
      onRow?.(row)
      await out.add(row)
    }
    await out.flush()
    table(name).written = out.written
    progress(name)
  }

  await copyHistory('system_history', COLLECTIONS.systemHistory, systemHistoryRow, (row) => {
    const system = systemId(row.system_id)
    return system ? { ...row, system_id: system } : null
  })

  // The left entries already there, so the derived ones don't repeat them
  const leftKey = (faction: string, system: string, time: Date): string =>
    `${faction}|${system}|${String(time.getTime())}`
  const existingLeft = new Set<string>()
  await copyHistory(
    'faction_history',
    COLLECTIONS.factionHistory,
    factionHistoryRow,
    (row) => {
      const faction = factionId(row.faction_id)
      const system = systemId(row.system_id)
      return faction && system ? { ...row, faction_id: faction, system_id: system } : null
    },
    (row) => {
      if (row.left === true)
        existingLeft.add(leftKey(row.faction_id as string, row.system_id as string, row.updated_at as Date))
    },
  )

  await copyHistory('station_history', COLLECTIONS.stationHistory, stationHistoryRow, (row) => {
    const station = stationId(row.station_id)
    return station ? { ...row, station_id: station } : null
  })

  // --- Left entries: each time a faction drops out of a system's faction list, it left then
  {
    const out = writer('faction_history')
    let previous = null as { system: string; names: Map<string, { name: string; id: string | null }> } | null
    const cursor = mongo
      .collection(COLLECTIONS.systemHistory)
      .find(
        {},
        {
          projection: { system_id: 1, system_name: 1, system_name_lower: 1, updated_at: 1, updated_by: 1, factions: 1 },
          batchSize,
        },
      )
      .sort({ system_id: 1, updated_at: 1 })
      .allowDiskUse(true)
    for await (const record of cursor) {
      const system = systemId(record.system_id)
      const time = date(record.updated_at)
      if (!system || !time) {
        previous = null
        continue
      }
      const names = new Map<string, { name: string; id: string | null }>()
      for (const faction of Array.isArray(record.factions) ? (record.factions as MongoDoc[]) : []) {
        if (typeof faction.name_lower === 'string') {
          names.set(faction.name_lower, { name: String(faction.name), id: id(faction.faction_id) })
        }
      }
      if (previous?.system === system) {
        for (const [nameLower, faction] of previous.names) {
          if (names.has(nameLower)) continue
          // Old system history may lack faction ids: find them by name
          const faction_id = factionId(faction.id) ?? factionIdsByName.get(nameLower) ?? null
          if (!faction_id) {
            report.leftEntries.skippedUnknownFaction += 1
            continue
          }
          const key = leftKey(faction_id, system, time)
          if (existingLeft.has(key)) continue
          existingLeft.add(key)
          report.leftEntries.derived += 1
          await out.add({
            faction_id,
            system_id: system,
            system: typeof record.system_name === 'string' ? record.system_name : null,
            system_lower: typeof record.system_name_lower === 'string' ? record.system_name_lower : null,
            updated_at: time,
            updated_by: typeof record.updated_by === 'string' ? record.updated_by : null,
            state: 'none',
            influence: 0,
            happiness: '',
            active_states: [],
            pending_states: [],
            recovering_states: [],
            conflicts: [],
            left: true,
          })
        }
      }
      previous = { system, names }
    }
    await out.flush()
    table('faction_history').written += out.written
    log(`faction_history: ${String(report.leftEntries.derived)} left entries derived from system history`)
  }

  if (!dryRun) {
    // New presences must come after the copied ones, and the planner needs statistics
    await sql`SELECT setval(pg_get_serial_sequence('faction_presence', 'position'),
                            greatest((SELECT max(position) FROM faction_presence), 1))`.execute(db)
    await sql`ANALYZE`.execute(db)
  }
  report.conversion = conversion.toJSON()
  return report
}
