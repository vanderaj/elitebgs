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
// must reproduce the committed DB fixtures (which tools/fixtures/build.js generated the
// same way). ObjectIds are random on every run, so documents are compared by what they
// refer to (system, faction and station names) rather than by id.

import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

import mongoose, { type mongo } from 'mongoose'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { loadEnv } from '../../shared/load-env.js'
import type * as DbModule from '../src/db.ts'
import type * as JournalModule from '../src/journal.ts'

const require = createRequire(import.meta.url)
const root = path.join(import.meta.dirname, '..', '..')
const listenerDir = path.join(import.meta.dirname, '..')
// Documents as Extended JSON: ObjectIds are { $oid } objects
type ExtendedJsonDoc = Record<string, unknown>
const { toExtendedJson } = require(path.join(root, 'tools', 'fixtures', 'ejson')) as {
  toExtendedJson: (docs: unknown) => ExtendedJsonDoc[]
}

interface SampleMessage {
  header: Record<string, unknown> & { gameversion?: string }
  message: Record<string, unknown> & {
    event: string
    timestamp: string
    StarSystem?: string
    MarketID?: number
    Factions?: { Name: string }[]
    SystemFaction?: { Name: string }
  }
}

const TEST_DB = 'elite_bgs_test_listener'
const fixtureDir = path.join(root, 'test', 'fixtures', 'db')
const sample = fs
  .readFileSync(path.join(root, 'test', 'fixtures', 'eddn', 'bgs-sample.ndjson'), 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((line) => JSON.parse(line) as SampleMessage)
// Collections the listener writes (configs is seeded, ticks come from tick.edcd.io)
const listenerCollections = [
  'ebgssystemv5',
  'ebgsfactionv5',
  'ebgsstationv5',
  'ebgshistorysystemv5',
  'ebgshistoryfactionv5',
  'ebgshistorystationv5',
]

const JUMP_EVENTS = new Set(['FSDJump', 'Location', 'CarrierJump'])

// The modules read their configuration when imported, so they are loaded once the test
// environment is set up (in beforeAll); the type-only imports above load nothing
let dbModule: typeof DbModule
let journalModule: typeof JournalModule
let db: mongo.Db

function readFixture(name: string): ExtendedJsonDoc[] {
  return JSON.parse(fs.readFileSync(path.join(fixtureDir, `${name}.json`), 'utf8')) as ExtendedJsonDoc[]
}

beforeAll(async () => {
  loadEnv(listenerDir)
  const url = new URL(process.env.MONGO_URL ?? '')
  url.pathname = `/${TEST_DB}`
  process.env.MONGO_URL = url.toString()
  process.env.BUGSNAG_ENABLED = 'false'

  dbModule = await import('../src/db.ts')
  await dbModule.connectDb()
  if (dbModule.connectedDbName() !== TEST_DB) throw new Error('Refusing to run outside the test database')
  const connected = mongoose.connection.db
  if (!connected) throw new Error('Not connected')
  db = connected
  // Drop collections (not just documents) so the indexes are the current models' ones
  for (const { name } of await db.listCollections().toArray()) {
    if (!name.startsWith('system.')) await db.collection(name).drop()
  }
  // Create every model's indexes (unique keys guard concurrent writes)
  const { allModels } = await import('../src/data/models.ts')
  for (const model of allModels) await model.init()
  journalModule = await import('../src/journal.ts')
  const [{ _id, ...config } = {}] = readFixture('configs')
  await db.collection('configs').insertOne(config)
})

afterAll(async () => {
  await dbModule.closeDb()
})

/** Replace ObjectIds with labels naming the document they point to; drop history ids. */
function normalize(collections: Record<string, ExtendedJsonDoc[]>): Record<string, unknown[]> {
  const labels = new Map<string, string>()
  const oid = (doc: ExtendedJsonDoc): string => (doc._id as { $oid: string }).$oid
  for (const s of collections.ebgssystemv5 ?? []) labels.set(oid(s), `system:${String(s.name_lower)}`)
  for (const f of collections.ebgsfactionv5 ?? []) labels.set(oid(f), `faction:${String(f.name_lower)}`)
  for (const s of collections.ebgsstationv5 ?? []) {
    labels.set(oid(s), `station:${String(s.name_lower)}@${String(s.system_lower)}`)
  }
  const relabel = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(relabel)
    if (value && typeof value === 'object') {
      if ('$oid' in value && typeof value.$oid === 'string') return labels.get(value.$oid) ?? 'unknown-id'
      // History entries' own ids are random and refer to nothing: drop them
      const id: unknown = '_id' in value ? value._id : undefined
      const unlabelledId =
        typeof id === 'object' && id !== null && '$oid' in id && typeof id.$oid === 'string' && !labels.has(id.$oid)
      return Object.fromEntries(
        Object.entries(value)
          .filter(([key]) => key !== '_id' || !unlabelledId)
          .map(([key, v]) => [key, relabel(v)]),
      )
    }
    return value
  }
  // Key order differs between Mongoose versions; sort keys so the documents order the same
  const canonical = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonical)
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
      )
    }
    return value
  }
  const out: Record<string, unknown[]> = {}
  for (const [name, docs] of Object.entries(collections)) {
    out[name] = docs
      .map((doc) => canonical(relabel(doc)))
      .map((doc) => JSON.stringify(doc))
      .sort()
      .map((doc) => JSON.parse(doc) as unknown)
  }
  return out
}

describe('replaying the EDDN sample', () => {
  it('reproduces the committed fixtures', async () => {
    const newest = Math.max(...sample.map((m) => Date.parse(m.message.timestamp)))
    // Replay as if live, one hour after the newest message. (Faking the global Date
    // breaks the driver's replica-set monitoring from Mongoose 8 on.)
    const journal = new journalModule.Journal({ now: () => newest + 60 * 60 * 1000 })
    for (const m of sample) {
      await journal.trackSystem(m.message, m.header)
    }

    const actual: Record<string, ExtendedJsonDoc[]> = {}
    const expected: Record<string, ExtendedJsonDoc[]> = {}
    for (const name of listenerCollections) {
      actual[name] = toExtendedJson(await db.collection(name).find({}).toArray())
      expected[name] = readFixture(name)
    }
    const a = normalize(actual)
    const e = normalize(expected)
    for (const name of listenerCollections) {
      expect(a[name]?.length, name).toBe(e[name]?.length)
      expect(a[name], name).toEqual(e[name])
    }
  })
})

describe('a faction leaving a system', () => {
  it('ends its history there with a left entry, the same one the migration derives', async () => {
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

    const history = db.collection('ebgshistoryfactionv5')
    const left = await history.find({ left: true }).toArray()
    expect(left).toHaveLength(1)
    expect(left[0]).toMatchObject({
      faction_name: leaving.Name,
      system: jump.message.StarSystem,
      updated_at: new Date(message.timestamp),
      influence: 0,
      state: 'none',
      active_states: [],
    })
    const faction = await db.collection('ebgsfactionv5').findOne({ name_lower: leaving.Name.toLowerCase() })
    const presences = (faction?.faction_presence ?? []) as { system_name: string }[]
    expect(presences.some((p) => p.system_name === jump.message.StarSystem)).toBe(false)
    expect(await history.countDocuments({ systems: { $exists: true } })).toBe(0)

    // The migration writes the same entry for data recorded before the listener did
    // (loaded by path: the backend is its own package, and the migration needs nothing from its node_modules)
    const { up } = (await import(path.join(root, 'backend', 'migrations', '20261221-faction-history-left.ts'))) as {
      up: (db: mongo.Db, options: { log: () => void }) => Promise<{ left: Record<string, number> }>
    }
    await history.deleteMany({ left: true })
    const report = await up(db, { log: () => undefined })
    expect(report.left).toEqual({ found: 1, written: 1, skippedUnknownFaction: 0 })
    const derived = await history.find({ left: true }).toArray()
    const strip = (doc: object): object => Object.fromEntries(Object.entries(doc).filter(([key]) => key !== '_id'))
    expect(derived.map(strip)).toEqual(left.map(strip))
    // and running it again changes nothing
    expect((await up(db, { log: () => undefined })).left.written).toBe(0)
  })
})

describe('message filter', () => {
  const jump = sample.find((m) => m.message.event === 'FSDJump') as SampleMessage & {
    message: { Factions: { Name: string }[]; SystemFaction: { Name: string } }
  }
  // A Docked message for a station the listener stored (others are fleet carriers, megaships
  // or stations owned by non-BGS factions, which it rejects for those reasons)
  const storedMarkets = new Set(readFixture('ebgsstationv5').map((s) => s.market_id))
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
    await db.collection('configs').replaceOne({}, { ...baseConfig, ...config })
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
    expect(await db.collection('ebgssystemv5').findOne({ name_lower: 'legacy only system' })).toBeNull()
  })

  it('counts expected rejections instead of reporting them as errors', async () => {
    const { rejections } = journalModule
    await db.collection('configs').replaceOne({}, baseConfig)
    const before = rejections['old-software-version'] ?? 0
    await journal.trackSystem(structuredClone(jump.message), { ...jump.header, ...edmc('5.0.0') })
    expect(rejections['old-software-version']).toBe(before + 1)
  })

  it('ignores systems with no BGS factions, such as prison ship systems', async () => {
    const { rejections } = journalModule
    await db.collection('configs').replaceOne({}, baseConfig)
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
    expect(await db.collection('ebgssystemv5').findOne({ name_lower: 'prison ship test system' })).toBeNull()

    // A prison megaship's operator in control, even with a minor faction listed
    const megaship = structuredClone(jump.message)
    megaship.StarSystem = 'Prison Megaship Test System'
    megaship.SystemAddress = 6
    megaship.SystemFaction = { Name: 'Independent Detention Foundation' }
    megaship.SystemGovernment = '$government_Prison;'
    await journal.trackSystem(megaship, jump.header)
    expect(rejections['no-bgs-factions']).toBe(before + 2)
    expect(await db.collection('ebgssystemv5').findOne({ name_lower: 'prison megaship test system' })).toBeNull()
  })

  it('creates one record when concurrent messages bring the same new faction', async () => {
    await db.collection('configs').replaceOne({}, baseConfig)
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
    expect(await db.collection('ebgsfactionv5').countDocuments({ name_lower: 'race test faction' })).toBe(1)
    const faction = await db.collection('ebgsfactionv5').findOne({ name_lower: 'race test faction' })
    const presences = (faction?.faction_presence ?? []) as { system_name: string }[]
    expect(presences.map((p) => p.system_name).sort()).toEqual(messages.map((m) => m.StarSystem).sort())
  })

  it('rolls back the master record when the history write fails', async () => {
    await db.collection('configs').replaceOne({}, baseConfig)
    const message = structuredClone(jump.message)
    message.StarSystem = 'Rollback Test System'
    message.SystemAddress = 2
    const { rejections } = journalModule
    const rejectedBefore = JSON.stringify(rejections)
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
    expect(await db.collection('ebgssystemv5').findOne({ name_lower: 'rollback test system' })).toBeNull()
    expect(await db.collection('ebgshistorysystemv5').countDocuments({ system: 'Rollback Test System' })).toBe(0)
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
