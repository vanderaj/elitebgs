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

// The MongoDB → PostgreSQL copy: the old fixtures must become exactly the committed table
// fixtures (ids kept), and the awkward cases an old database holds (duplicate records,
// dangling references, dropped fields, missing left entries) must come out as documented.

import { ObjectId, type Db, type MongoClient } from 'mongodb'
import { afterEach, describe, expect, it } from 'vitest'

import type { OpenDatabase } from '@elitebgs/db'
import { dumpRows, readFixtureRows } from '@elitebgs/db/testing'

import { copyDatabase } from '../src/copy.ts'
import { copyFixtures, scratchMongo, scratchPostgres, tableFixturesDir } from './helpers.ts'

const quiet = { log: () => undefined }

const POWERPLAY_COLUMNS = new Set([
  'controlling_power',
  'powers',
  'powerplay_state',
  'powerplay_control_progress',
  'powerplay_reinforcement',
  'powerplay_undermining',
  'powerplay_conflict_progress',
  'powerplay_updated_at',
])

function withoutPowerplay(row: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(row).filter(([key]) => !POWERPLAY_COLUMNS.has(key)))
}

/** A row whose conflicts (and their sides) leave out installation_id. */
function withoutInstallationLinks(row: Record<string, unknown>): Record<string, unknown> {
  const strip = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(strip)
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value)
          .filter(([key]) => key !== 'installation_id')
          .map(([key, inner]) => [key, strip(inner)]),
      )
    }
    return value
  }
  return Array.isArray(row.conflicts) ? { ...row, conflicts: strip(row.conflicts) } : row
}

describe('copying the old MongoDB fixtures', () => {
  it('reproduces the committed table fixtures, ids included', async () => {
    const { rows, report } = await copyFixtures()
    const expected = readFixtureRows(tableFixturesDir)
    // The old MongoDB sites never stored PowerPlay: those columns come from replaying the EDDN
    // sample (eddn_listener's replay test), so they are left out of this comparison
    rows.systems = rows.systems.map(withoutPowerplay)
    expected.systems = expected.systems.map(withoutPowerplay)
    // Nor megaships (stored since faction-owned ones count as BGS assets)
    const megaships = new Set(expected.stations.filter((s) => s.type === 'megaship').map((s) => s._id))
    expected.stations = expected.stations.filter((s) => !megaships.has(s._id))
    expected.station_history = expected.station_history.filter((h) => !megaships.has(h.station_id))
    // Nor installations, or the links conflicts have to them (migration 0009)
    expected.installations = []
    for (const table of ['systems', 'system_history', 'faction_presence', 'faction_history'] as const) {
      expected[table] = expected[table].map(withoutInstallationLinks)
    }
    for (const table of Object.keys(expected) as (keyof typeof expected)[]) {
      expect(rows[table], table).toEqual(expected[table])
    }
    expect(report.conversion).toEqual({ unknownFields: {}, invalid: {} })
    expect(report.duplicatePresences).toBe(0)
    expect(report.stationsWithoutSystem).toBe(0)
    for (const [table, counts] of Object.entries(report.tables)) {
      expect(counts.duplicates, table).toBe(0)
      expect(counts.orphans, table).toBe(0)
      expect(counts.written, table).toBe(counts.read)
    }
  })
})

// --- Hand-made awkward data

const oid = () => new ObjectId()
const t = (iso: string) => new Date(iso)

/** A small database with one of each problem the copy handles. */
function awkwardDatabase() {
  const s1Old = oid()
  const s1New = oid()
  const s2 = oid()
  const missingSystem = oid()
  const f1 = oid()
  const f1Old = oid()
  const f2 = oid()
  const st1 = oid()
  const ref = (id: ObjectId, name: string) => ({ faction_id: id, name, name_lower: name.toLowerCase() })
  const presence = (system: ObjectId, name: string) => ({
    system_id: system,
    system_name: name,
    system_name_lower: name.toLowerCase(),
    state: 'none',
    influence: 0.5,
    happiness: '$faction_happinessband2;',
    active_states: [],
    pending_states: [],
    recovering_states: [],
    conflicts: [],
    updated_at: t('2026-12-01T00:00:00Z'),
  })
  const systemHistory = (system: ObjectId, name: string, time: string, factions: unknown[]) => ({
    _id: oid(),
    system_id: system,
    system_name: name,
    system_name_lower: name.toLowerCase(),
    updated_at: t(time),
    updated_by: 'EDDN',
    population: 1000,
    factions,
    conflicts: [],
    __v: 0,
  })
  const ids = { s1Old, s1New, s2, missingSystem, f1, f1Old, f2, st1 }
  const collections: Record<string, Record<string, unknown>[]> = {
    configs: [{ _id: oid(), time_offset: 120000, whitelisted_software: ['.*'], version_software: [], __v: 0 }],
    ticktimesv4: [
      { _id: oid(), time: t('2026-12-01T12:00:00Z'), updated_at: t('2026-12-01T12:00:00Z') },
      // the same tick stored twice
      { _id: oid(), time: t('2026-12-01T12:00:00Z'), updated_at: t('2026-12-01T13:00:00Z') },
    ],
    ebgsusers: [
      {
        _id: oid(),
        id: '1001',
        username: 'a',
        access: 'SUPERUSER',
        factions: [{ id: f1, name: 'F1', name_lower: 'f1' }],
      },
      // a second record for the same Discord user
      { _id: oid(), id: '1001', username: 'a again', access: 'NORMAL' },
    ],
    ebgssystemv5: [
      // two records for one system address: the newer survives
      { _id: s1Old, name: 'Sol', name_lower: 'sol', system_address: '10', updated_at: t('2026-11-01T00:00:00Z') },
      {
        _id: s1New,
        name: 'Sol',
        name_lower: 'sol',
        system_address: 10,
        population: 5000,
        eddb_id: 17,
        updated_at: t('2026-12-01T00:00:00Z'),
        __v: 0,
      },
      { _id: s2, name: 'Lave', name_lower: 'lave', system_address: '20', updated_at: t('2026-12-01T00:00:00Z') },
    ],
    ebgsfactionv5: [
      {
        _id: f1,
        name: 'F1',
        name_lower: 'f1',
        updated_at: t('2026-12-01T00:00:00Z'),
        // in the merged system twice (once under each record), and in a system that is gone
        faction_presence: [
          presence(s1Old, 'Sol'),
          presence(s2, 'Lave'),
          presence(s1New, 'Sol'),
          presence(missingSystem, 'Gone'),
        ],
      },
      // an older record of the same faction
      { _id: f1Old, name: 'F1', name_lower: 'f1', updated_at: t('2026-10-01T00:00:00Z'), faction_presence: [] },
      {
        _id: f2,
        name: 'F2',
        name_lower: 'f2',
        updated_at: t('2026-12-01T00:00:00Z'),
        faction_presence: [presence(s2, 'Lave'), presence(s2, 'Lave')],
        eddb_id: 3,
        surprise: true,
      },
    ],
    ebgsstationv5: [
      {
        _id: st1,
        name: 'Port',
        name_lower: 'port',
        market_id: '128000000',
        system_id: missingSystem,
        services: [
          { name: 'Dock', name_lower: 'dock' },
          { name: 'Shipyard', name_lower: 'shipyard' },
        ],
        updated_at: t('2026-12-01T00:00:00Z'),
      },
    ],
    ebgshistorysystemv5: [
      // F2 drops out of Lave's list: it left then
      systemHistory(s2, 'Lave', '2026-11-01T00:00:00Z', [ref(f1, 'F1'), ref(f2, 'F2')]),
      systemHistory(s2, 'Lave', '2026-11-02T00:00:00Z', [ref(f1, 'F1')]),
      // ...and out of Sol's (old record), where a left entry already exists
      systemHistory(s1Old, 'Sol', '2026-11-01T00:00:00Z', [ref(f1, 'F1'), ref(f2, 'F2')]),
      systemHistory(s1Old, 'Sol', '2026-11-03T00:00:00Z', [ref(f1, 'F1')]),
      // history of a system that is gone
      systemHistory(missingSystem, 'Gone', '2026-11-01T00:00:00Z', []),
    ],
    ebgshistoryfactionv5: [
      {
        _id: oid(),
        faction_id: f2,
        faction_name: 'F2',
        faction_name_lower: 'f2',
        system_id: s1Old,
        system: 'Sol',
        system_lower: 'sol',
        updated_at: t('2026-11-03T00:00:00Z'),
        state: 'none',
        influence: 0,
        left: true,
      },
      {
        _id: oid(),
        faction_id: f1Old,
        system_id: s2,
        system: 'Lave',
        system_lower: 'lave',
        updated_at: t('2026-11-01T00:00:00Z'),
        influence: 0.5,
        // the old per-entry list of every system the faction was in
        systems: [{ name: 'Lave', name_lower: 'lave' }],
      },
    ],
    ebgshistorystationv5: [],
  }
  return { ids, collections }
}

let mongo: { client: MongoClient; db: Db } | undefined
let target: OpenDatabase | undefined

afterEach(async () => {
  await mongo?.client.close()
  await target?.close()
  mongo = undefined
  target = undefined
})

async function loadAwkward() {
  mongo = await scratchMongo()
  target = await scratchPostgres()
  const data = awkwardDatabase()
  for (const [name, docs] of Object.entries(data.collections)) {
    if (docs.length > 0) await mongo.db.collection(name).insertMany(docs)
  }
  return { db: mongo.db, target, ...data }
}

describe('copying an old database with problems', () => {
  it('merges duplicates, remaps references, skips what dangles and reports it all', async () => {
    const { db, target, ids } = await loadAwkward()
    const report = await copyDatabase({ mongo: db, target, ...quiet })
    const rows = await dumpRows(target.pool)
    const hex = (id: ObjectId) => id.toHexString()

    // configs: the source's row replaces the default
    expect(rows.configs).toHaveLength(1)
    expect(rows.configs[0]).toMatchObject({ time_offset: '120000', whitelisted_software: ['.*'] })

    // ticks and users: one per unique key; an unknown access level becomes NORMAL
    expect(rows.ticks).toHaveLength(1)
    expect(report.tables.ticks).toMatchObject({ read: 2, written: 1, duplicates: 1 })
    expect(rows.users).toHaveLength(1)
    expect(rows.users[0]).toMatchObject({ id: '1001', username: 'a', access: 'NORMAL' })
    expect(rows.users[0]?.factions).toEqual([{ id: hex(ids.f1), name: 'F1', name_lower: 'f1' }])

    // systems: the newer of the two Sol records, under its own id; eddb_id and __v dropped
    expect(rows.systems.map((s) => s._id).sort()).toEqual([hex(ids.s1New), hex(ids.s2)].sort())
    expect(rows.systems.find((s) => s._id === hex(ids.s1New))).toMatchObject({
      system_address: '10',
      population: '5000',
    })
    expect(report.tables.systems).toMatchObject({ read: 3, written: 2, duplicates: 1 })

    // factions: the newer F1; F1's presences in Sol (twice, after merging) become one, the
    // one in the missing system is dropped, and F2's repeated Lave presence is counted
    expect(rows.factions.map((f) => f._id).sort()).toEqual([hex(ids.f1), hex(ids.f2)].sort())
    const presences = rows.faction_presence.map((p) => `${String(p.faction_id)}@${String(p.system_id)}`)
    expect(presences.sort()).toEqual(
      [`${hex(ids.f1)}@${hex(ids.s1New)}`, `${hex(ids.f1)}@${hex(ids.s2)}`, `${hex(ids.f2)}@${hex(ids.s2)}`].sort(),
    )
    expect(report.duplicatePresences).toBe(1)
    expect(report.tables.faction_presence).toMatchObject({ orphans: 2 })
    // F1's presences keep their list order
    const f1Presences = rows.faction_presence.filter((p) => p.faction_id === hex(ids.f1))
    expect(f1Presences.map((p) => p.system_id)).toEqual([hex(ids.s1New), hex(ids.s2)])

    // stations: kept without their missing system; services stored as names
    expect(rows.stations).toHaveLength(1)
    expect(rows.stations[0]).toMatchObject({ system_id: null, services: ['Dock', 'Shipyard'], market_id: '128000000' })
    expect(report.stationsWithoutSystem).toBe(1)

    // history: moved to the surviving records; the gone system's history is skipped
    expect(report.tables.system_history).toMatchObject({ read: 5, written: 4, orphans: 1 })
    expect(new Set(rows.system_history.map((h) => h.system_id))).toEqual(new Set([hex(ids.s1New), hex(ids.s2)]))
    const oldEntry = rows.faction_history.find((h) => h.left !== true)
    expect(oldEntry).toMatchObject({ faction_id: hex(ids.f1), system_id: hex(ids.s2) })
    expect(oldEntry).not.toHaveProperty('systems')

    // left entries: F2 leaving Lave is derived; leaving Sol was already recorded
    expect(report.leftEntries).toEqual({ derived: 1, skippedUnknownFaction: 0 })
    const left = rows.faction_history
      .filter((h) => h.left === true)
      .map((h) => `${String(h.faction_id)}@${String(h.system_id)}@${String(h.updated_at)}`)
    expect(left.sort()).toEqual(
      [
        `${hex(ids.f2)}@${hex(ids.s2)}@2026-11-02T00:00:00.000Z`,
        `${hex(ids.f2)}@${hex(ids.s1New)}@2026-11-03T00:00:00.000Z`,
      ].sort(),
    )
    expect(rows.faction_history.find((h) => h.left === true && h.system_id === hex(ids.s2))).toMatchObject({
      influence: 0,
      state: 'none',
      happiness: '',
      active_states: [],
      system: 'Lave',
    })

    // only the unexpected field is reported; __v, eddb_id and systems are dropped silently
    expect(report.conversion).toEqual({ unknownFields: { ebgsfactionv5: { surprise: 1 } }, invalid: {} })
  })

  it('reads everything but writes nothing in a dry run', async () => {
    const { db, target } = await loadAwkward()
    const dry = await copyDatabase({ mongo: db, target, dryRun: true, ...quiet })
    const rows = await dumpRows(target.pool)
    for (const table of ['systems', 'factions', 'faction_presence', 'faction_history', 'users'] as const) {
      expect(rows[table], table).toHaveLength(0)
    }
    expect(dry.tables.systems).toMatchObject({ read: 3, written: 2 })
    expect(dry.leftEntries.derived).toBe(1)
  })

  it('refuses a target that already has data', async () => {
    const { db, target } = await loadAwkward()
    await copyDatabase({ mongo: db, target, ...quiet })
    await expect(copyDatabase({ mongo: db, target, ...quiet })).rejects.toThrow(/already has data in ticks/)
  })
})
