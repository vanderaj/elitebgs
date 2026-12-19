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

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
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
  'ebgshistorystationv5'
]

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
  // Load every model before Date is faked: a schema built afterwards would see the fake class.
  for (const file of fs.readdirSync(path.join(listenerDir, 'models'))) {
    if (file.endsWith('.js')) require(path.join(listenerDir, 'models', file))
  }
  for (const { name } of await db.listCollections().toArray()) {
    if (!name.startsWith('system.')) await db.collection(name).deleteMany({})
  }
  const configs = JSON.parse(fs.readFileSync(path.join(fixtureDir, 'configs.json'), 'utf8'))
  const { _id, ...config } = configs[0] // eslint-disable-line no-unused-vars
  await db.collection('configs').insertOne(config)
})

afterAll(async () => {
  vi.useRealTimers()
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
          .map(([key, v]) => [key, relabel(v)])
      )
    }
    return value
  }
  const out = {}
  for (const [name, docs] of Object.entries(collections)) {
    out[name] = docs
      .map((doc) => relabel(doc))
      .map((doc) => JSON.stringify(doc))
      .sort()
      .map((doc) => JSON.parse(doc))
  }
  return out
}

describe('replaying the EDDN sample', () => {
  it('reproduces the committed fixtures', async () => {
    const newest = Math.max(...sample.map((m) => Date.parse(m.message.timestamp)))
    vi.useFakeTimers({ toFake: ['Date'], now: newest + 60 * 60 * 1000 })

    const Journal = require(path.join(listenerDir, 'schemas', 'journalv5'))
    const journal = new Journal()
    // EDDB is gone: its lookups only ever return null now, so skip the network calls.
    journal.getSystemEDDBIdByAddress = async () => null
    journal.getFactionEDDBId = async () => null
    journal.getStationEDDBIdByMarketId = async () => null
    for (const m of sample) {
      await journal.trackSystem(m.message, m.header)
    }

    vi.useRealTimers()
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
