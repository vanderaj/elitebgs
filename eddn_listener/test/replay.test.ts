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

// Characterization test: replaying the committed EDDN sample through the real listener
// must reproduce the committed table fixtures (test/fixtures/db, which tools/fixtures/build.js
// generates the same way). Ids are new on every run, so rows are compared by what they refer
// to (system, faction and station names) rather than by id.

import fs from 'node:fs'
import path from 'node:path'

import type { Kysely } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { databaseSettings, postgresEnv, type Database, type FactionId } from '@elitebgs/db'
import { dumpRows, freshSchema, loadRows, readFixtureRows, type TableName, type TableRows } from '@elitebgs/db/testing'
import { z } from 'zod'

import { loadEnv } from '@elitebgs/service/env'
import type * as DbModule from '../src/db.ts'
import type * as JournalModule from '../src/journal/index.ts'
import type { SpanshRecord, SpanshStation } from '../src/spansh/convert.ts'

interface SampleMessage {
  header: Record<string, unknown> & { gameversion?: string }
  message: Record<string, unknown> & {
    event: string
    timestamp: string
    StarSystem?: string
    SystemAddress?: number
    MarketID?: number
    Factions?: { Name: string }[]
    SystemFaction?: { Name: string }
  }
}

type Row = Record<string, unknown>

const TEST_SCHEMA = 'test_eddn_listener'
const root = path.join(import.meta.dirname, '..', '..')
const listenerDir = path.join(import.meta.dirname, '..')
const fixtures = readFixtureRows(path.join(root, 'test', 'fixtures', 'db'))
const sample = fs
  .readFileSync(path.join(root, 'test', 'fixtures', 'eddn', 'bgs-sample.ndjson'), 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((line) => JSON.parse(line) as SampleMessage)
// Tables the listener writes (configs is seeded, ticks come from tick.edcd.io)
const listenerTables = [
  'systems',
  'factions',
  'faction_presence',
  'stations',
  'installations',
  'system_history',
  'faction_history',
  'station_history',
] as const satisfies readonly TableName[]

const JUMP_EVENTS = new Set(['FSDJump', 'Location', 'CarrierJump'])

// The modules read their configuration when imported, so they are loaded once the test
// environment is set up (in beforeAll); the type-only imports above load nothing
let dbModule: typeof DbModule
let journalModule: typeof JournalModule
let db: Kysely<Database>
let closeSetup: () => Promise<void>
let dump: () => Promise<Required<TableRows>>

beforeAll(async () => {
  loadEnv(listenerDir)
  process.env.POSTGRES_SCHEMA = TEST_SCHEMA
  process.env.BUGSNAG_ENABLED = 'false'
  const env = z.object(postgresEnv).parse(process.env)
  const setup = await freshSchema({ ...databaseSettings(env, 'elitebgs-listener-test'), schema: TEST_SCHEMA })
  db = setup.db
  closeSetup = setup.close
  dump = () => dumpRows(setup.pool)
  await loadRows(setup, { configs: fixtures.configs })

  dbModule = await import('../src/db.ts')
  await dbModule.checkDatabase()
  journalModule = await import('../src/journal/index.ts')
})

afterAll(async () => {
  await dbModule.closeDb()
  await closeSetup()
})

const OBJECT_ID = /^[0-9a-f]{24}$/

/**
 * Replace ids with labels naming the row they point to, drop history rows' own ids, and
 * number each faction's presences from 0 (positions are global counters).
 */
function normalize(tables: Partial<Record<TableName, Row[]>>): Record<string, unknown[]> {
  const labels = new Map<string, string>()
  for (const s of tables.systems ?? []) labels.set(String(s._id), `system:${String(s.name_lower)}`)
  for (const f of tables.factions ?? []) labels.set(String(f._id), `faction:${String(f.name_lower)}`)
  for (const s of tables.stations ?? []) {
    labels.set(String(s._id), `station:${String(s.name_lower)}@${String(s.system_lower)}`)
  }
  for (const i of tables.installations ?? []) {
    labels.set(String(i._id), `installation:${String(i.name_lower)}@${labels.get(String(i.system_id)) ?? ''}`)
  }
  const relabel = (value: unknown, key?: string): unknown => {
    if (Array.isArray(value)) return value.map((v) => relabel(v))
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value)
          // History rows' own ids are new on every run and refer to nothing
          .filter(([k, v]) => !(k === '_id' && typeof v === 'string' && !labels.has(v)))
          .map(([k, v]) => [k, relabel(v, k)]),
      )
    }
    if (typeof value === 'string' && key !== 'name' && OBJECT_ID.test(value)) return labels.get(value) ?? 'unknown-id'
    return value
  }
  const presences = [...(tables.faction_presence ?? [])].sort((a, b) => Number(a.position) - Number(b.position))
  const rank = new Map<string, number>()
  const numbered = presences.map((p) => {
    const n = rank.get(String(p.faction_id)) ?? 0
    rank.set(String(p.faction_id), n + 1)
    return { ...p, position: n }
  })
  // jsonb keys come back in its own order; sort keys so rows compare as text
  const canonical = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonical)
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((k) => [k, canonical((value as Row)[k])]),
      )
    }
    return value
  }
  const out: Record<string, unknown[]> = {}
  for (const table of listenerTables) {
    const rows = table === 'faction_presence' ? numbered : (tables[table] ?? [])
    out[table] = rows
      .map((row) => JSON.stringify(canonical(relabel(row))))
      .sort()
      .map((row) => JSON.parse(row) as unknown)
  }
  return out
}

/** Replace the configs row's filter settings. */
async function setConfig(config: {
  time_offset: number
  blacklisted_software: string[]
  version_software: { name: string; version: string }[]
  whitelisted_software: string[]
}): Promise<void> {
  await db
    .updateTable('configs')
    .set({ ...config, version_software: JSON.stringify(config.version_software) })
    .execute()
}

const systemNamed = (nameLower: string) =>
  db.selectFrom('systems').select('_id').where('name_lower', '=', nameLower).executeTakeFirst()

describe('replaying the EDDN sample', () => {
  it('reproduces the committed fixtures', async () => {
    const newest = Math.max(...sample.map((m) => Date.parse(m.message.timestamp)))
    // Replay as if live, one hour after the newest message. (A fake global Date would
    // also fake the timers the database driver relies on.)
    const journal = new journalModule.Journal({ now: () => newest + 60 * 60 * 1000 })
    for (const m of sample) {
      await journal.trackSystem(m.message, m.header)
    }

    const a = normalize(await dump())
    const e = normalize(fixtures)
    for (const table of listenerTables) {
      expect(a[table]?.length, table).toBe(e[table]?.length)
      expect(a[table], table).toEqual(e[table])
    }
  })
})

describe('a faction leaving a system', () => {
  it('ends its history there with a left entry', async () => {
    const newest = Math.max(...sample.map((m) => Date.parse(m.message.timestamp)))
    // The latest jump into a system with several factions, replayed half an hour later without
    // one of its non-controlling factions
    const jump = sample
      .filter((m) => JUMP_EVENTS.has(m.message.event) && (m.message.Factions?.length ?? 0) >= 3)
      .sort((a, b) => Date.parse(b.message.timestamp) - Date.parse(a.message.timestamp))[0]
    if (!jump) throw new Error('The sample has no jump into a system with three factions')
    const leaving = jump.message.Factions?.find((f) => f.Name !== jump.message.SystemFaction?.Name)
    if (!leaving) throw new Error('No non-controlling faction')
    const message = {
      ...jump.message,
      timestamp: new Date(newest + 30 * 60 * 1000).toISOString(),
      Factions: jump.message.Factions?.filter((f) => f !== leaving),
    }
    const journal = new journalModule.Journal({ now: () => newest + 60 * 60 * 1000 })
    await journal.trackSystem(message, jump.header)

    const left = await db
      .selectFrom('faction_history as h')
      .innerJoin('factions as f', 'f._id', 'h.faction_id')
      .select(['f.name', 'f.updated_at as faction_updated_at', 'h.system', 'h.updated_at', 'h.influence', 'h.state'])
      .select(['h.active_states', 'h.pending_states', 'h.conflicts', 'h.happiness'])
      .where('h.left', '=', true)
      .execute()
    expect(left).toEqual([
      {
        name: leaving.Name,
        faction_updated_at: new Date(message.timestamp),
        system: jump.message.StarSystem,
        updated_at: new Date(message.timestamp),
        influence: 0,
        state: 'none',
        happiness: '',
        active_states: [],
        pending_states: [],
        conflicts: [],
      },
    ])
    const stillPresent = await db
      .selectFrom('faction_presence as p')
      .innerJoin('factions as f', 'f._id', 'p.faction_id')
      .select('p.system_name')
      .where('f.name_lower', '=', leaving.Name.toLowerCase())
      .where('p.system_name', '=', jump.message.StarSystem ?? '')
      .execute()
    expect(stillPresent).toHaveLength(0)
  })
})

describe("a faction's allegiance and government", () => {
  it('follow a newer message, and an older one from another system does not undo them (#252)', async () => {
    const newest = Math.max(...sample.map((m) => Date.parse(m.message.timestamp)))
    const jump = sample
      .filter((m) => JUMP_EVENTS.has(m.message.event) && (m.message.Factions?.length ?? 0) >= 2)
      .sort((a, b) => Date.parse(b.message.timestamp) - Date.parse(a.message.timestamp))[0]
    if (!jump) throw new Error('The sample has no jump into a system with two factions')
    const changing = jump.message.Factions?.[1]
    if (!changing) throw new Error('No second faction')
    const affiliation = () =>
      db
        .selectFrom('factions')
        .select(['allegiance', 'government'])
        .where('name_lower', '=', changing.Name.toLowerCase())
        .executeTakeFirstOrThrow()
    const before = await affiliation()
    const journal = new journalModule.Journal({ now: () => newest + 3 * 60 * 60 * 1000 })
    const at = (minutes: number) => new Date(newest + minutes * 60 * 1000).toISOString()
    const withAffiliation = (allegiance: string, government: string) =>
      jump.message.Factions?.map((f) => (f === changing ? { ...f, Allegiance: allegiance, Government: government } : f))

    // The faction becomes an independent cooperative
    await journal.trackSystem(
      { ...jump.message, timestamp: at(120), Factions: withAffiliation('Independent', 'Cooperative') },
      jump.header,
    )
    expect(await affiliation()).toEqual({ allegiance: 'independent', government: 'cooperative' })

    // An older message, from a system the database hasn't seen, still has the old values
    await journal.trackSystem(
      {
        ...jump.message,
        StarSystem: 'Allegiance Test System',
        SystemAddress: 7,
        timestamp: at(110),
        Factions: withAffiliation(before.allegiance ?? 'Federation', before.government ?? 'Democracy'),
      },
      jump.header,
    )
    expect(await systemNamed('allegiance test system')).toBeDefined()
    expect(await affiliation()).toEqual({ allegiance: 'independent', government: 'cooperative' })
  })
})

describe('factions listed with 0 influence', () => {
  it('are left out unless they control the system (#234)', async () => {
    const newest = Math.max(...sample.map((m) => Date.parse(m.message.timestamp)))
    const jump = sample.find(
      (m) =>
        JUMP_EVENTS.has(m.message.event) &&
        (m.message.Factions?.length ?? 0) >= 2 &&
        !(Array.isArray(m.message.Conflicts) && m.message.Conflicts.length > 0),
    )
    if (!jump?.message.Factions)
      throw new Error('The sample has no jump without conflicts into a system with two factions')
    const factions = jump.message.Factions
    const journal = new journalModule.Journal({ now: () => newest + 3 * 60 * 60 * 1000 })
    const presenceIn = (system: string) =>
      db
        .selectFrom('faction_presence as p')
        .innerJoin('factions as f', 'f._id', 'p.faction_id')
        .select(['f.name', 'p.influence'])
        .where('p.system_name_lower', '=', system)
        .orderBy('f.name')
        .execute()

    // A leftover listed at 0 beside the system's real factions
    const extra = { ...factions[0], Name: 'Zero Influence Leftover', Influence: 0 }
    await journal.trackSystem(
      {
        ...jump.message,
        StarSystem: 'Zero Influence Test System',
        SystemAddress: 8,
        timestamp: new Date(newest + 60 * 60 * 1000).toISOString(),
        Factions: [...factions, extra],
      },
      jump.header,
    )
    const stored = await presenceIn('zero influence test system')
    expect(stored.map((p) => p.name)).not.toContain('Zero Influence Leftover')
    expect(stored).toHaveLength(factions.length)

    // A controlling faction at 0 (a new colony) stays
    const controlling = jump.message.SystemFaction?.Name ?? ''
    await journal.trackSystem(
      {
        ...jump.message,
        StarSystem: 'Zero Influence Colony',
        SystemAddress: 9,
        timestamp: new Date(newest + 60 * 60 * 1000).toISOString(),
        Factions: factions.map((f) => (f.Name === controlling ? { ...f, Influence: 0 } : f)),
      },
      jump.header,
    )
    expect(await presenceIn('zero influence colony')).toContainEqual({ name: controlling, influence: 0 })
  })
})

describe('message filter', () => {
  const jump = sample.find((m) => m.message.event === 'FSDJump') as SampleMessage & {
    message: { Factions: { Name: string }[]; SystemFaction: { Name: string } }
  }
  // A Docked message for a station the listener stored (others are fleet carriers, megaships
  // or stations owned by non-BGS factions, which it rejects for those reasons)
  const storedMarkets = new Set(fixtures.stations.map((s) => String(s.market_id)))
  const docked = sample.find((m) => m.message.event === 'Docked' && storedMarkets.has(String(m.message.MarketID)))
  if (!docked) throw new Error('The sample has no Docked message for a stored station')
  const dockedSample: SampleMessage = docked
  const baseConfig = {
    time_offset: 60000,
    blacklisted_software: [],
    version_software: [{ name: 'E:D Market Connector [Windows]', version: '6.1.2' }],
    whitelisted_software: ['.*'],
  }
  let journal: JournalModule.Journal

  beforeAll(() => {
    journal = new journalModule.Journal()
  })

  async function check(
    kind: 'jump' | 'dock',
    header: Record<string, unknown>,
    config: Record<string, unknown> = {},
    timestamp?: string,
  ): Promise<string> {
    await setConfig({ ...baseConfig, ...config })
    const source = kind === 'dock' ? dockedSample : jump
    const message = structuredClone(source.message)
    if (timestamp) message.timestamp = timestamp
    const fullHeader = { ...source.header, ...header }
    try {
      if (kind === 'dock') await journal.checkMessageDock(message, fullHeader)
      else await journal.checkMessageJump(message, fullHeader)
      return 'accepted'
    } catch (err) {
      return err instanceof Error ? err.message : String(err)
    }
  }

  const edmc = (version: string): Record<string, string> => ({
    softwareName: 'E:D Market Connector [Windows]',
    softwareVersion: version,
  })

  it('rejects legacy or unknown game versions before any database work', async () => {
    const { rejections } = journalModule
    const before = rejections['legacy-game-version'] ?? 0
    const message = structuredClone(jump.message)
    message.StarSystem = 'Legacy Only System'
    message.SystemAddress = 1
    for (const gameversion of ['3.8.0.407', '', undefined]) {
      await journal.trackSystem(message, { ...jump.header, gameversion })
    }
    expect(rejections['legacy-game-version']).toBe(before + 3)
    expect(await systemNamed('legacy only system')).toBeUndefined()
  })

  it('counts expected rejections instead of reporting them as errors', async () => {
    const { rejections } = journalModule
    await setConfig(baseConfig)
    const before = rejections['old-software-version'] ?? 0
    await journal.trackSystem(structuredClone(jump.message), { ...jump.header, ...edmc('5.0.0') })
    expect(rejections['old-software-version']).toBe(before + 1)
  })

  it('ignores systems with no BGS factions, such as prison ship systems', async () => {
    const { rejections } = journalModule
    await setConfig(baseConfig)
    const before = rejections['no-bgs-factions'] ?? 0
    const message = structuredClone(jump.message)
    message.StarSystem = 'Prison Ship Test System'
    message.SystemAddress = 2
    message.Population = 0
    message.SystemFaction = { Name: "Pilots' Federation Local Branch" }
    message.Factions = [{ ...jump.message.Factions[0], Name: "Pilots' Federation Local Branch" }]
    message.Conflicts = []
    await journal.trackSystem(message, jump.header)
    expect(rejections['no-bgs-factions']).toBe(before + 1)
    expect(await systemNamed('prison ship test system')).toBeUndefined()

    // A prison megaship's operator in control, even with a minor faction listed
    const megaship = structuredClone(jump.message)
    megaship.StarSystem = 'Prison Megaship Test System'
    megaship.SystemAddress = 6
    megaship.SystemFaction = { Name: 'Independent Detention Foundation' }
    megaship.SystemGovernment = '$government_Prison;'
    await journal.trackSystem(megaship, jump.header)
    expect(rejections['no-bgs-factions']).toBe(before + 2)
    expect(await systemNamed('prison megaship test system')).toBeUndefined()
  })

  it('counts jumps into unpopulated systems as unpopulated, not invalid', async () => {
    const { rejections } = journalModule
    await setConfig(baseConfig)
    const before = rejections.unpopulated ?? 0
    const invalidBefore = rejections['invalid-message'] ?? 0
    // What the game sends for a system with no factions
    const unpopulated: Record<string, unknown> = {
      ...structuredClone(jump.message),
      StarSystem: 'Unpopulated Test System',
      SystemAddress: 101,
      SystemAllegiance: '',
      Population: 0,
    }
    delete unpopulated.SystemFaction
    delete unpopulated.Factions
    delete unpopulated.Conflicts
    await journal.trackSystem(unpopulated, jump.header)
    await journal.trackSystem({ ...unpopulated, SystemAddress: 102, Factions: [] }, jump.header)
    expect(rejections.unpopulated).toBe(before + 2)
    expect(rejections['invalid-message'] ?? 0).toBe(invalidBefore)
    expect(await systemNamed('unpopulated test system')).toBeUndefined()
  })

  it('counts fleet carriers as fleet carriers, whatever distance they give', async () => {
    const { rejections } = journalModule
    await setConfig(baseConfig)
    const before = rejections['fleet-carrier'] ?? 0
    const invalidBefore = rejections['invalid-message'] ?? 0
    const carrier: Record<string, unknown> = {
      ...structuredClone(dockedSample.message),
      StationType: 'FleetCarrier',
      MarketID: 3_700_000_001,
      DistFromStarLS: 0,
    }
    await journal.trackSystem(carrier, dockedSample.header)
    delete carrier.DistFromStarLS
    await journal.trackSystem(carrier, dockedSample.header)
    expect(rejections['fleet-carrier']).toBe(before + 2)
    expect(rejections['invalid-message'] ?? 0).toBe(invalidBefore)
  })

  it('keeps megaships only when a faction of their own system owns them', async () => {
    const { rejections } = journalModule
    await setConfig(baseConfig)
    const before = rejections.megaship ?? 0
    const message: Record<string, unknown> = structuredClone(dockedSample.message)
    const systemLower = String(message.StarSystem).toLowerCase()
    const stationsAt = (marketId: number) =>
      db.selectFrom('stations').select('_id').where('market_id', '=', String(marketId)).execute()
    // The owner of the docked station is present in its system: a megaship it owns is kept
    await journal.trackSystem({ ...message, StationType: 'MegaShip', MarketID: 3_800_000_001 }, dockedSample.header)
    expect(await stationsAt(3_800_000_001)).toHaveLength(1)

    // A faction stored elsewhere but not in this system, and a power's stronghold carrier
    const elsewhere = fixtures.factions.find(
      (f) =>
        !fixtures.faction_presence.some((p) => p.faction_id === f._id && String(p.system_name_lower) === systemLower),
    )
    if (!elsewhere) throw new Error('The fixtures have no faction outside the docked system')
    for (const [marketId, owner] of [
      [3_800_000_002, String(elsewhere.name)],
      [3_800_000_003, 'Pranav Antal'],
    ] as const) {
      await journal.trackSystem(
        { ...message, StationType: 'MegaShip', MarketID: marketId, StationFaction: { Name: owner } },
        dockedSample.header,
      )
      expect(await stationsAt(marketId)).toHaveLength(0)
    }
    expect(rejections.megaship).toBe(before + 2)
  })

  it("turns away the Independent Rescue Coalition's stations", async () => {
    const { rejections } = journalModule
    await setConfig(baseConfig)
    const before = rejections['non-bgs-faction-station'] ?? 0
    const rescue = {
      ...structuredClone(dockedSample.message),
      StationType: 'MegaShip',
      MarketID: 3_800_000_004,
      StationFaction: { Name: 'Independent Rescue Coalition' },
    }
    await journal.trackSystem(rescue, dockedSample.header)
    expect(rejections['non-bgs-faction-station']).toBe(before + 1)
  })

  it("takes an empty system allegiance from the controlling faction's", async () => {
    await setConfig(baseConfig)
    const message = structuredClone(jump.message)
    message.StarSystem = 'Empty Allegiance Test System'
    message.SystemAddress = 103
    message.SystemAllegiance = ''
    message.Factions = message.Factions.map((faction) =>
      faction.Name === message.SystemFaction.Name ? { ...faction, Allegiance: 'Empire' } : faction,
    )
    await journal.trackSystem(message, jump.header)
    const system = await db
      .selectFrom('systems')
      .select('allegiance')
      .where('name_lower', '=', 'empty allegiance test system')
      .executeTakeFirst()
    expect(system?.allegiance).toBe('empire')
  })

  it('creates one record when concurrent messages bring the same new faction', async () => {
    await setConfig(baseConfig)
    const messages = [3, 4, 5].map((address) => {
      const message = structuredClone(jump.message)
      message.StarSystem = `Race Test System ${String(address)}`
      message.SystemAddress = address
      message.Factions = message.Factions.map((f, i) => (i === 0 ? { ...f, Name: 'Race Test Faction' } : f))
      if (message.SystemFaction.Name === jump.message.Factions[0]?.Name)
        message.SystemFaction.Name = 'Race Test Faction'
      return message
    })
    const { failures } = journalModule
    const failuresBefore = failures.count
    await Promise.all(messages.map((m) => journal.trackSystem(m, jump.header)))
    expect(failures.count).toBe(failuresBefore)
    const factions = await db
      .selectFrom('factions')
      .select('_id')
      .where('name_lower', '=', 'race test faction')
      .execute()
    expect(factions).toHaveLength(1)
    const factionId = factions[0]?._id
    if (factionId === undefined) throw new Error('the faction was not created')
    const presences = await db
      .selectFrom('faction_presence')
      .select('system_name')
      .where('faction_id', '=', factionId)
      .execute()
    expect(presences.map((p) => p.system_name).sort()).toEqual(messages.map((m) => m.StarSystem).sort())
  })

  it('rolls back the master record when the history write fails', async () => {
    await setConfig(baseConfig)
    const message = structuredClone(jump.message)
    message.StarSystem = 'Rollback Test System'
    message.SystemAddress = 2
    const { rejections } = journalModule
    const rejectedBefore = JSON.stringify(rejections)
    const counts = async () => Object.fromEntries(Object.entries(await dump()).map(([t, rows]) => [t, rows.length]))
    const before = await counts()
    let historyCalls = 0
    const { listenerData } = await import('../src/data/listener.ts')
    const failingJournal = new journalModule.Journal({
      data: {
        ...listenerData,
        insertSystemHistory: () => {
          historyCalls++
          return Promise.reject(new Error('history write failed'))
        },
      },
    })
    await failingJournal.trackSystem(message, jump.header)
    expect(JSON.stringify(rejections)).toBe(rejectedBefore)
    expect(historyCalls).toBeGreaterThan(0)
    expect(await systemNamed('rollback test system')).toBeUndefined()
    // Nothing of the message was kept: no system, presences or history rows
    expect(await counts()).toEqual(before)
  })

  for (const kind of ['jump', 'dock'] as const) {
    it(`${kind}: applies minimum versions, blacklist and whitelist`, async () => {
      expect(await check(kind, edmc('6.1.2'))).toBe('accepted')
      expect(await check(kind, edmc('6.1.3-beta3'))).toBe('accepted')
      expect(await check(kind, edmc('6.1.1'))).toMatch(/old version/)
      expect(await check(kind, edmc('5.13.1'))).toMatch(/old version/)
      // Tools without a minimum are accepted at any version
      expect(await check(kind, { softwareName: 'SomeTool', softwareVersion: '0.0.1' })).toBe('accepted')
      expect(await check(kind, edmc('6.1.2'), { blacklisted_software: ['market connector'] })).toMatch(/blacklisted/)
      expect(await check(kind, edmc('6.1.2'), { whitelisted_software: [] })).toMatch(/not from whitelisted/)
      expect(await check(kind, edmc('6.1.2'), { whitelisted_software: ['^EDDiscovery$'] })).toMatch(
        /not from whitelisted/,
      )
      // A listed tool with a version semver can't read is rejected with a clear reason
      const limpet = { softwareName: 'Journal Limpet', softwareVersion: '2026.04.08.1907' }
      expect(
        await check(kind, limpet, { version_software: [{ name: 'Journal Limpet', version: '2026.1.1' }] }),
      ).toMatch(/unparseable version/)
    })

    it(`${kind}: rejects timestamps before 2017-10-07 or in the future`, async () => {
      expect(await check(kind, edmc('6.1.2'), {}, '2017-01-01T00:00:00Z')).toMatch(/too old or in the future/)
      const future = new Date(Date.now() + 10 * 60 * 1000).toISOString()
      expect(await check(kind, edmc('6.1.2'), {}, future)).toMatch(/too old or in the future/)
    })
  }
})

describe('installations', () => {
  const storedMarkets = new Set(fixtures.stations.map((s) => String(s.market_id)))
  const docked = sample.find((m) => m.message.event === 'Docked' && storedMarkets.has(String(m.message.MarketID)))
  if (!docked) throw new Error('The sample has no Docked message for a stored station')
  const dockedSample: SampleMessage = docked
  const system = { StarSystem: dockedSample.message.StarSystem, SystemAddress: dockedSample.message.SystemAddress }
  const stationName = String(dockedSample.message.StationName)
  let journal: JournalModule.Journal

  beforeAll(async () => {
    journal = new journalModule.Journal()
    await setConfig({
      time_offset: 60000,
      blacklisted_software: [],
      version_software: [],
      whitelisted_software: ['.*'],
    })
  })

  const installation = (name: string) =>
    db
      .selectFrom('installations as i')
      .innerJoin('systems as s', 's._id', 'i.system_id')
      .select([
        'i.name',
        'i.seen_in',
        'i.controlling_minor_faction_id',
        'i.controlling_minor_faction_source',
        'i.first_seen',
        'i.last_seen',
      ])
      .where('s.system_address', '=', String(system.SystemAddress))
      .where('i.name_lower', '=', name.toLowerCase())
      .executeTakeFirst()

  function signals(timestamp: string, list: { SignalName: string; SignalType?: string }[], where = system) {
    return {
      event: 'FSSSignalDiscovered',
      timestamp,
      ...where,
      StarPos: [0, 0, 0],
      signals: list.map((signal) => ({ timestamp, ...signal })),
    }
  }

  it('records installations from signals, and nothing else they list', async () => {
    const time = new Date(Date.now() - 60_000).toISOString()
    await journal.trackSystem(
      signals(time, [
        { SignalName: 'Test Transmittal Hub', SignalType: 'Installation' },
        { SignalName: '$MULTIPLAYER_SCENARIO42_TITLE;', SignalType: 'Installation' },
        { SignalName: stationName, SignalType: 'Installation' }, // a settlement signalled as one
        { SignalName: 'Some Carrier ABC-123', SignalType: 'FleetCarrier' },
      ]),
      dockedSample.header,
    )
    expect(await installation('Test Transmittal Hub')).toMatchObject({
      name: 'Test Transmittal Hub',
      seen_in: ['signal'],
      controlling_minor_faction_id: null,
    })
    expect(await installation(stationName)).toBeUndefined()
    expect(await installation('$MULTIPLAYER_SCENARIO42_TITLE;')).toBeUndefined()
  })

  it('counts installations in systems the database does not know', async () => {
    const { rejections } = journalModule
    const before = rejections['installation-system-unknown'] ?? 0
    await journal.trackSystem(
      signals(new Date().toISOString(), [{ SignalName: 'Nowhere Hub', SignalType: 'Installation' }], {
        StarSystem: 'Installation Test Unknown System',
        SystemAddress: 104,
      }),
      dockedSample.header,
    )
    expect(rejections['installation-system-unknown']).toBe(before + 1)
  })

  it('takes an owner from a conflict stake, which an older message never replaces', async () => {
    const { listenerData } = await import('../src/data/listener.ts')
    const systemRow = await systemNamed(String(system.StarSystem).toLowerCase())
    // Factions as the replay stored them (its own ids)
    const [owner, other] = await db.selectFrom('factions').select('_id').orderBy('_id').limit(2).execute()
    if (!systemRow || !owner || !other) throw new Error('Run the whole file: the replay stores the data')
    const sight = (time: string, faction: FactionId) =>
      listenerData.sightInstallation({
        systemId: systemRow._id,
        name: 'Test Transmittal Hub',
        seenIn: 'conflict',
        time,
        owner: faction,
      })
    await sight('2026-12-20T00:00:00Z', owner._id)
    await sight('2026-12-19T00:00:00Z', other._id) // older: ignored
    const row = await installation('Test Transmittal Hub')
    expect(row?.controlling_minor_faction_id).toBe(owner._id)
    expect(row?.seen_in).toEqual(['conflict', 'signal'])
    expect(row?.first_seen.toISOString()).toBe('2026-12-19T00:00:00.000Z')
    await sight('2026-12-21T00:00:00Z', other._id) // newer: the new owner
    const newer = await installation('Test Transmittal Hub')
    expect(newer?.controlling_minor_faction_id).toBe(other._id)
    expect(newer?.controlling_minor_faction_source).toBe('conflict')

    // A commander's report on the website (as the backend writes it): an older conflict leaves
    // it, a newer one replaces it and says a conflict reported the owner again
    await db
      .updateTable('installations')
      .set({
        controlling_minor_faction_id: owner._id,
        controlling_minor_faction_updated_at: '2026-12-22T00:00:00Z',
        controlling_minor_faction_source: 'commander',
      })
      .where('name_lower', '=', 'test transmittal hub')
      .execute()
    await sight('2026-12-21T12:00:00Z', other._id)
    const kept = await installation('Test Transmittal Hub')
    expect([kept?.controlling_minor_faction_id, kept?.controlling_minor_faction_source]).toEqual([
      owner._id,
      'commander',
    ])
    await sight('2026-12-23T00:00:00Z', other._id)
    const replaced = await installation('Test Transmittal Hub')
    expect([replaced?.controlling_minor_faction_id, replaced?.controlling_minor_faction_source]).toEqual([
      other._id,
      'conflict',
    ])
  })
})

describe('stations from ApproachSettlement, and construction sites', () => {
  const storedMarkets = new Set(fixtures.stations.map((s) => String(s.market_id)))
  const docked = sample.find((m) => m.message.event === 'Docked' && storedMarkets.has(String(m.message.MarketID)))
  if (!docked) throw new Error('The sample has no Docked message for a stored station')
  const dockedSample: SampleMessage = docked
  const newest = Math.max(...sample.map((m) => Date.parse(m.message.timestamp)))
  const at = (minutes: number) => new Date(newest + minutes * 60 * 1000).toISOString()
  let journal: JournalModule.Journal

  beforeAll(async () => {
    await setConfig({
      time_offset: 60000,
      blacklisted_software: [],
      version_software: [],
      whitelisted_software: ['.*'],
    })
    journal = new journalModule.Journal({ now: () => newest + 6 * 60 * 60 * 1000 })
  })

  /** An ApproachSettlement message with the docked sample's station, as the game sends it. */
  function approach(fields: Record<string, unknown> = {}): Record<string, unknown> {
    const m = dockedSample.message as Record<string, unknown>
    return {
      event: 'ApproachSettlement',
      timestamp: at(60),
      StarSystem: m.StarSystem,
      SystemAddress: m.SystemAddress,
      StarPos: m.StarPos,
      MarketID: m.MarketID,
      Name: m.StationName,
      StationFaction: m.StationFaction,
      StationGovernment: m.StationGovernment,
      StationAllegiance: m.StationAllegiance,
      StationEconomy: m.StationEconomy,
      StationEconomies: m.StationEconomies,
      StationServices: m.StationServices,
      BodyID: 3,
      BodyName: `${String(m.StarSystem)} 1 a`,
      Latitude: 1.5,
      Longitude: -20.25,
      ...fields,
    }
  }

  const stationByMarket = (marketId: unknown) =>
    db.selectFrom('stations').selectAll().where('market_id', '=', String(marketId)).executeTakeFirst()

  async function rejected(reason: string, message: Record<string, unknown>): Promise<number> {
    const before = journalModule.rejections[reason] ?? 0
    await journal.trackSystem(message, dockedSample.header)
    return (journalModule.rejections[reason] ?? 0) - before
  }

  it('updates a known station, keeping its type and distance', async () => {
    const before = await stationByMarket(dockedSample.message.MarketID)
    if (!before) throw new Error('The docked station is not stored')
    const services = [...(dockedSample.message.StationServices as string[]), 'approach-test-service']
    await journal.trackSystem(approach({ StationServices: services }), dockedSample.header)

    const after = await stationByMarket(dockedSample.message.MarketID)
    expect(after?.services).toContain('approach-test-service')
    expect(after?.updated_at).toEqual(new Date(at(60)))
    expect(after?.type).toBe(before.type)
    expect(after?.distance_from_star).toBe(before.distance_from_star)
    const history = await db
      .selectFrom('station_history')
      .select(['type', 'services'])
      .where('station_id', '=', before._id)
      .where('updated_at', '=', new Date(at(60)))
      .execute()
    expect(history).toEqual([{ type: before.type, services }])
  })

  it('creates a new station without type or distance, which a Docked message fills in', async () => {
    const marketId = 3_999_999_001
    await journal.trackSystem(approach({ MarketID: marketId, Name: 'Approach Test Hub' }), dockedSample.header)
    const created = await stationByMarket(marketId)
    expect(created).toMatchObject({ name: 'Approach Test Hub', type: null, distance_from_star: null })
    expect(created?.controlling_minor_faction_id).not.toBeNull()

    await journal.trackSystem(
      {
        ...dockedSample.message,
        timestamp: at(90),
        MarketID: marketId,
        StationName: 'Approach Test Hub',
        StationType: 'OnFootSettlement',
        DistFromStarLS: 1234.5,
      },
      dockedSample.header,
    )
    expect(await stationByMarket(marketId)).toMatchObject({ type: 'onfootsettlement', distance_from_star: 1234.5 })
  })

  it('turns away settlements without a market and those of non-BGS factions', async () => {
    const guardian = approach({ MarketID: undefined, StationFaction: undefined, Name: 'Guardian Structure' })
    expect(await rejected('settlement-without-market', guardian)).toBe(1)
    const engineer = approach({ MarketID: 3_999_999_002, StationFaction: { Name: 'Domino Green' } })
    expect(await rejected('non-bgs-faction-station', engineer)).toBe(1)
    expect(await stationByMarket(3_999_999_002)).toBeUndefined()
  })

  it('rejects construction sites without storing them', async () => {
    const depot = {
      ...dockedSample.message,
      timestamp: at(30),
      MarketID: 3_999_999_101,
      StationName: 'Orbital Construction Site: Test Relay',
      StationType: 'SpaceConstructionDepot',
      StationGovernment: '$government_Megaconstruction;',
      StationFaction: { Name: 'Brewer Corporation' },
      DistFromStarLS: 0,
    }
    expect(await rejected('construction-site', depot)).toBe(1)
    expect(await rejected('construction-site', { ...depot, timestamp: at(31) })).toBe(1)
    const ship = {
      ...depot,
      MarketID: 3_999_999_102,
      StationType: 'SurfaceStation',
      StationGovernment: '$government_Anarchy;',
    }
    ship.StationName = '$EXT_PANEL_ColonisationShip; Test Claim'
    expect(await rejected('construction-site', ship)).toBe(1)
    const site = approach({
      MarketID: 3_999_999_103,
      Name: 'Planetary Construction Site: Test Works',
      StationGovernment: '$government_Megaconstruction;',
    })
    expect(await rejected('construction-site', site)).toBe(1)

    for (const marketId of [3_999_999_101, 3_999_999_102, 3_999_999_103]) {
      expect(await stationByMarket(marketId)).toBeUndefined()
    }
  })
})

describe('topping up PowerPlay from Spansh (--powerplay-only)', () => {
  it('sets a system’s PowerPlay values only when they are newer than the stored ones', async () => {
    const { listenerData } = await import('../src/data/listener.ts')
    const { powerplayOf } = await import('../src/journal/systems.ts')
    const stored = await db
      .selectFrom('systems')
      .select(['system_address', 'powerplay_updated_at'])
      .where('powerplay_updated_at', 'is not', null)
      .orderBy('_id')
      .executeTakeFirstOrThrow()
    const address = stored.system_address
    const storedAt = stored.powerplay_updated_at ?? new Date(0)
    const fields = { ControllingPower: 'Yuri Grom', Powers: ['Yuri Grom'], PowerplayState: 'Exploited' }

    const older = powerplayOf(fields, new Date(storedAt.getTime() - 1000))
    expect(await listenerData.fillPowerplay(address, older)).toBe(false)

    const newer = powerplayOf(fields, new Date(storedAt.getTime() + 1000))
    expect(await listenerData.fillPowerplay(address, newer)).toBe(true)
    const after = await db
      .selectFrom('systems')
      .select(['controlling_power', 'powers', 'powerplay_state', 'powerplay_reinforcement'])
      .where('system_address', '=', address)
      .executeTakeFirstOrThrow()
    expect(after).toEqual({
      controlling_power: 'Yuri Grom',
      powers: ['Yuri Grom'],
      powerplay_state: 'exploited',
      powerplay_reinforcement: null,
    })

    expect(await listenerData.fillPowerplay('1', newer)).toBe(false)
  })
})

// A site moved from MongoDB has old data only: the migration tool's copy of the old fixtures is
// exactly what the replay stored (tools/mongo-to-postgres copy.test.ts). Its operators run the
// Spansh import over it (docs/ops/migrate-from-mongodb.md) to fill in what changed since.
describe('backfilling a moved site from a Spansh dump', () => {
  it('adds missing stations and settlements, updates stale ones, and keeps newer data', async () => {
    const { toDockMessages } = await import('../src/spansh/convert.ts')
    const journal = new journalModule.Journal({ source: 'Spansh', trustedSource: true })
    const stored = await db
      .selectFrom('stations')
      .selectAll()
      .where('type', '=', 'orbis')
      .where('controlling_minor_faction_cased', 'is not', null)
      .orderBy('_id')
      .executeTakeFirstOrThrow()
    if (!stored.system_id) throw new Error('The station has no system')
    const system = await db
      .selectFrom('systems')
      .selectAll()
      .where('_id', '=', stored.system_id)
      .executeTakeFirstOrThrow()
    const storedAt = stored.updated_at ?? new Date(0)
    const at = (ms: number) => new Date(storedAt.getTime() + ms).toISOString()
    const owner = String(stored.controlling_minor_faction_cased)
    // type null: a settlement Spansh lists without one
    const station = (id: number, name: string, updateTime: string, type: string | null = 'Outpost'): SpanshStation => ({
      id,
      name,
      ...(type === null ? {} : { type }),
      updateTime,
      government: 'Corporate',
      primaryEconomy: 'Industrial',
      allegiance: 'Independent',
      controllingFaction: owner,
      distanceToArrival: 500,
    })
    const importRecord = async (stations: SpanshStation[], bodies: NonNullable<SpanshRecord['bodies']> = []) => {
      const record: SpanshRecord = {
        id64: Number(system.system_address),
        name: system.name,
        coords: { x: system.x ?? 0, y: system.y ?? 0, z: system.z ?? 0 },
        stations,
        bodies,
      }
      for (const { message, header } of toDockMessages(record).messages) await journal.trackSystem(message, header)
    }
    const byMarket = (marketId: number | string) =>
      db
        .selectFrom('stations')
        .select(['name', 'type', 'government', 'updated_at'])
        .where('market_id', '=', String(marketId))
        .executeTakeFirst()

    // An older dump changes nothing the site has
    await importRecord([station(Number(stored.market_id), stored.name, at(-86_400_000))])
    expect((await byMarket(stored.market_id))?.type).toBe('orbis')
    // A newer one updates it, and adds a station and a settlement the site never saw
    await importRecord(
      [station(Number(stored.market_id), stored.name, at(86_400_000), 'Coriolis Starport')],
      [
        {
          distanceToArrival: 800,
          stations: [station(3_900_000_001, 'Backfill Test Settlement', at(1000), null)],
        },
        { stations: [station(3_900_000_002, 'Backfill Test Outpost', at(1000))] },
      ],
    )
    expect((await byMarket(stored.market_id))?.type).toBe('coriolis')
    expect(await byMarket(3_900_000_002)).toMatchObject({ name: 'Backfill Test Outpost', type: 'outpost' })
    expect(await byMarket(3_900_000_001)).toMatchObject({
      name: 'Backfill Test Settlement',
      type: null,
      government: '$government_corporate;',
    })
  })
})
