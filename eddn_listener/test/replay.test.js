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

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'

const require = createRequire(import.meta.url)
const root = path.join(import.meta.dirname, '..', '..')
const listenerDir = path.join(import.meta.dirname, '..')
const { loadEnv } = require(path.join(root, 'shared', 'load-env'))
const { toExtendedJson } = require(path.join(root, 'tools', 'fixtures', 'ejson'))

const TEST_DB = 'elite_bgs_test_listener'
const fixtureDir = path.join(root, 'test', 'fixtures', 'db')
const sample = fs
  .readFileSync(path.join(root, 'test', 'fixtures', 'eddn', 'bgs-sample.ndjson'), 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((line) => JSON.parse(line))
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

let mongoose
let db

beforeAll(async () => {
  loadEnv(listenerDir)
  const url = new URL(process.env.MONGO_URL)
  url.pathname = `/${TEST_DB}`
  process.env.MONGO_URL = url.toString()
  process.env.BUGSNAG_ENABLED = 'false'

  mongoose = require(path.join(listenerDir, 'node_modules', 'mongoose'))
  require(path.join(listenerDir, 'db'))
  await new Promise((resolve, reject) => {
    if (mongoose.connection.readyState === 1) return resolve()
    mongoose.connection.once('connected', resolve)
    mongoose.connection.once('error', reject)
  })
  db = mongoose.connection.db
  if (db.databaseName !== TEST_DB) throw new Error(`Refusing to run against ${db.databaseName}`)
  // Drop collections (not just documents) so the indexes are the current models' ones
  for (const { name } of await db.listCollections().toArray()) {
    if (!name.startsWith('system.')) await db.collection(name).drop()
  }
  // Load every model, and wait for its indexes (unique keys guard concurrent writes)
  for (const file of fs.readdirSync(path.join(listenerDir, 'models'))) {
    if (file.endsWith('.js')) require(path.join(listenerDir, 'models', file))
  }
  for (const model of Object.values(mongoose.models)) await model.init()
  const configs = JSON.parse(fs.readFileSync(path.join(fixtureDir, 'configs.json'), 'utf8'))
  const { _id, ...config } = configs[0] // eslint-disable-line no-unused-vars
  await db.collection('configs').insertOne(config)
})

afterAll(async () => {
  await mongoose?.connection.close()
})

/** Replace ObjectIds with labels naming the document they point to; drop history ids. */
function normalize(collections) {
  const labels = new Map()
  for (const s of collections.ebgssystemv5) labels.set(s._id.$oid, `system:${s.name_lower}`)
  for (const f of collections.ebgsfactionv5) labels.set(f._id.$oid, `faction:${f.name_lower}`)
  for (const s of collections.ebgsstationv5) labels.set(s._id.$oid, `station:${s.name_lower}@${s.system_lower}`)
  const relabel = (value) => {
    if (Array.isArray(value)) return value.map(relabel)
    if (value && typeof value === 'object') {
      if (typeof value.$oid === 'string') return labels.get(value.$oid) ?? 'unknown-id'
      return Object.fromEntries(
        Object.entries(value)
          .filter(([key]) => key !== '_id' || !('$oid' in value._id) || labels.has(value._id.$oid))
          .map(([key, v]) => [key, relabel(v)]),
      )
    }
    return value
  }
  // Key order differs between Mongoose versions; sort keys so the documents order the same
  const canonical = (value) => {
    if (Array.isArray(value)) return value.map(canonical)
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((key) => [key, canonical(value[key])]),
      )
    }
    return value
  }
  const out = {}
  for (const [name, docs] of Object.entries(collections)) {
    out[name] = docs
      .map((doc) => canonical(relabel(doc)))
      .map((doc) => JSON.stringify(doc))
      .sort()
      .map((doc) => JSON.parse(doc))
  }
  return out
}

describe('replaying the EDDN sample', () => {
  it('reproduces the committed fixtures', async () => {
    const newest = Math.max(...sample.map((m) => Date.parse(m.message.timestamp)))
    const Journal = require(path.join(listenerDir, 'schemas', 'journalv5'))
    const journal = new Journal()
    // Replay as if live, one hour after the newest message. (Faking the global Date
    // breaks the driver's replica-set monitoring from Mongoose 8 on.)
    journal.now = () => newest + 60 * 60 * 1000
    for (const m of sample) {
      await journal.trackSystem(m.message, m.header)
    }

    const actual = {}
    const expected = {}
    for (const name of listenerCollections) {
      actual[name] = toExtendedJson(await db.collection(name).find({}).toArray())
      expected[name] = JSON.parse(fs.readFileSync(path.join(fixtureDir, `${name}.json`), 'utf8'))
    }
    const a = normalize(actual)
    const e = normalize(expected)
    for (const name of listenerCollections) {
      expect(a[name].length, name).toBe(e[name].length)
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
    const leaving = jump.message.Factions.find((f) => f.Name !== jump.message.SystemFaction.Name)
    const message = {
      ...jump.message,
      timestamp: new Date(newest + 30 * 60 * 1000).toISOString(),
      Factions: jump.message.Factions.filter((f) => f !== leaving),
    }
    const Journal = require(path.join(listenerDir, 'schemas', 'journalv5'))
    const journal = new Journal()
    journal.now = () => newest + 60 * 60 * 1000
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
    expect(faction.faction_presence.some((p) => p.system_name === jump.message.StarSystem)).toBe(false)
    expect(await history.countDocuments({ systems: { $exists: true } })).toBe(0)

    // The migration writes the same entry for data recorded before the listener did
    const { up } = require(path.join(root, 'backend', 'migrations', '20261221-faction-history-left.js'))
    await history.deleteMany({ left: true })
    const report = await up(db, { log: () => {} })
    expect(report.left).toEqual({ found: 1, written: 1, skippedUnknownFaction: 0 })
    const derived = await history.find({ left: true }).toArray()
    const strip = (doc) => Object.fromEntries(Object.entries(doc).filter(([key]) => key !== '_id'))
    expect(derived.map(strip)).toEqual(left.map(strip))
    // and running it again changes nothing
    expect((await up(db, { log: () => {} })).left.written).toBe(0)
  })
})

describe('message filter', () => {
  const jump = sample.find((m) => m.message.event === 'FSDJump')
  // A Docked message for a station the listener stored (others are fleet carriers, megaships
  // or stations owned by non-BGS factions, which it rejects for those reasons)
  const storedMarkets = new Set(
    JSON.parse(fs.readFileSync(path.join(fixtureDir, 'ebgsstationv5.json'), 'utf8')).map((s) => s.market_id),
  )
  const docked = sample.find((m) => m.message.event === 'Docked' && storedMarkets.has(String(m.message.MarketID)))
  const baseConfig = {
    time_offset: 60000,
    blacklisted_software: [],
    version_software: [{ name: 'E:D Market Connector [Windows]', version: '6.1.2' }],
    whitelisted_software: ['.*'],
  }
  let journal

  beforeAll(() => {
    const Journal = require(path.join(listenerDir, 'schemas', 'journalv5'))
    journal = new Journal()
  })

  async function check(kind, header, config = {}, timestamp) {
    await db.collection('configs').replaceOne({}, { ...baseConfig, ...config })
    const source = kind === 'dock' ? docked : jump
    const message = structuredClone(source.message)
    if (timestamp) message.timestamp = timestamp
    const fn = kind === 'dock' ? journal.checkMessageDock : journal.checkMessageJump
    try {
      await fn(message, { ...source.header, ...header })
      return 'accepted'
    } catch (err) {
      return err.message
    }
  }

  const edmc = (version) => ({ softwareName: 'E:D Market Connector [Windows]', softwareVersion: version })

  it('rejects legacy or unknown game versions before any database work', async () => {
    const { rejections } = require(path.join(listenerDir, 'schemas', 'journalv5'))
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
    const { rejections } = require(path.join(listenerDir, 'schemas', 'journalv5'))
    await db.collection('configs').replaceOne({}, baseConfig)
    const before = rejections['old-software-version'] ?? 0
    await journal.trackSystem(structuredClone(jump.message), { ...jump.header, ...edmc('5.0.0') })
    expect(rejections['old-software-version']).toBe(before + 1)
  })

  it('ignores systems with no BGS factions, such as prison ship systems', async () => {
    const { rejections } = require(path.join(listenerDir, 'schemas', 'journalv5'))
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
      message.StarSystem = `Race Test System ${address}`
      message.SystemAddress = address
      message.Factions = message.Factions.map((f, i) => (i === 0 ? { ...f, Name: 'Race Test Faction' } : f))
      if (message.SystemFaction.Name === jump.message.Factions[0].Name) message.SystemFaction.Name = 'Race Test Faction'
      return message
    })
    const { failures } = require(path.join(listenerDir, 'schemas', 'journalv5'))
    const failuresBefore = failures.count
    await Promise.all(messages.map((m) => journal.trackSystem(m, jump.header)))
    expect(failures.count).toBe(failuresBefore)
    expect(await db.collection('ebgsfactionv5').countDocuments({ name_lower: 'race test faction' })).toBe(1)
    const faction = await db.collection('ebgsfactionv5').findOne({ name_lower: 'race test faction' })
    expect(faction.faction_presence.map((p) => p.system_name).sort()).toEqual(messages.map((m) => m.StarSystem).sort())
  })

  it('rolls back the master record when the history write fails', async () => {
    await db.collection('configs').replaceOne({}, baseConfig)
    const message = structuredClone(jump.message)
    message.StarSystem = 'Rollback Test System'
    message.SystemAddress = 2
    const { rejections } = require(path.join(listenerDir, 'schemas', 'journalv5'))
    const rejectedBefore = JSON.stringify(rejections)
    const original = journal.setSystemHistory
    let historyCalls = 0
    journal.setSystemHistory = async () => {
      historyCalls++
      throw new Error('history write failed')
    }
    try {
      await journal.trackSystem(message, jump.header)
    } finally {
      journal.setSystemHistory = original
    }
    expect(JSON.stringify(rejections)).toBe(rejectedBefore)
    expect(historyCalls).toBeGreaterThan(0)
    expect(await db.collection('ebgssystemv5').findOne({ name_lower: 'rollback test system' })).toBeNull()
    expect(await db.collection('ebgshistorysystemv5').countDocuments({ system: 'Rollback Test System' })).toBe(0)
  })

  for (const kind of ['jump', 'dock']) {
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
