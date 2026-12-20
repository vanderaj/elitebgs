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

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const path = require('path')
const { MongoClient } = require('mongodb')
const { loadEnv } = require(path.join(__dirname, '..', '..', 'shared', 'load-env'))
const dropEddbId = require('../migrations/20261220-drop-eddb-id')
const uniqueKeys = require('../migrations/20261220-unique-keys')
const factionHistoryLeft = require('../migrations/20261221-faction-history-left')

// Own collections in the test database, so the API fixtures are untouched.
const COLLECTION = 'migration_test_drop_eddb_id'

describe('migration 20261220-drop-eddb-id', () => {
  let client
  let coll

  beforeAll(async () => {
    loadEnv(path.join(__dirname, '..', '..'))
    const url = new URL(process.env.MONGO_URL)
    url.pathname = '/elite_bgs_test'
    client = new MongoClient(url.toString(), {
      auth: { username: process.env.MONGO_USER, password: process.env.MONGO_PASSWORD },
    })
    await client.connect()
    coll = client.db().collection(COLLECTION)
    await coll.drop().catch(() => {})
    const docs = []
    for (let i = 0; i < 2500; i++) docs.push({ name: `s${i}`, eddb_id: i % 3 === 0 ? i : null })
    docs.push({ name: 'already-clean' })
    await coll.insertMany(docs)
    await coll.createIndex({ eddb_id: 1 })
  })

  afterAll(async () => {
    await coll?.drop().catch(() => {})
    await client?.close()
  })

  const run = (opts) => dropEddbId.up(client.db(), { collections: [COLLECTION], log: () => {}, ...opts })

  it('dry run changes nothing', async () => {
    const report = await run({ dryRun: true })
    expect(report[COLLECTION]).toEqual({ matched: 2500, modified: 0, droppedIndexes: [] })
    expect(await coll.countDocuments({ eddb_id: { $exists: true } })).toBe(2500)
  })

  it('removes the field and index across batches, and is idempotent', async () => {
    const first = await run()
    expect(first[COLLECTION]).toEqual({ matched: 2500, modified: 2500, droppedIndexes: ['eddb_id_1'] })
    expect(await coll.countDocuments({ eddb_id: { $exists: true } })).toBe(0)
    expect(await coll.countDocuments()).toBe(2501)
    expect((await coll.indexes()).map((i) => i.name)).toEqual(['_id_'])

    const second = await run()
    expect(second[COLLECTION]).toEqual({ matched: 0, modified: 0, droppedIndexes: [] })
  })
})

describe('migration 20261220-unique-keys', () => {
  const CLEAN = 'migration_test_unique_clean'
  const DIRTY = 'migration_test_unique_dirty'
  let client
  let db

  const reset = async (name) => {
    await db
      .collection(name)
      .drop()
      .catch(() => {})
  }

  beforeAll(async () => {
    loadEnv(path.join(__dirname, '..', '..'))
    const url = new URL(process.env.MONGO_URL)
    url.pathname = '/elite_bgs_test'
    client = new MongoClient(url.toString(), {
      auth: { username: process.env.MONGO_USER, password: process.env.MONGO_PASSWORD },
    })
    await client.connect()
    db = client.db()
    await reset(CLEAN)
    await reset(DIRTY)
    await db.collection(CLEAN).insertMany([{ name_lower: 'a' }, { name_lower: 'b' }])
    await db.collection(CLEAN).createIndex({ name_lower: 1 }) // the old, non-unique index
    await db.collection(DIRTY).insertMany([{ name_lower: 'a' }, { name_lower: 'a' }, { name_lower: 'b' }])
    await db.collection(DIRTY).createIndex({ name_lower: 1 })
  })

  afterAll(async () => {
    if (db) {
      await reset(CLEAN)
      await reset(DIRTY)
    }
    await client?.close()
  })

  const targets = [
    { collection: CLEAN, field: 'name_lower' },
    { collection: DIRTY, field: 'name_lower' },
  ]
  const run = (opts) => uniqueKeys.up(db, { targets, log: () => {}, ...opts })
  const unique = async (name) => (await db.collection(name).indexes()).find((i) => i.name === 'name_lower_1')?.unique

  it('dry run changes nothing and lists duplicates', async () => {
    const report = await run({ dryRun: true })
    expect(report[CLEAN]).toEqual({ duplicates: [], action: 'would replace index' })
    expect(report[DIRTY]).toEqual({ duplicates: [{ value: 'a', count: 2 }], action: 'skipped: duplicates' })
    expect(await unique(CLEAN)).toBeUndefined()
  })

  it('makes clean collections unique, leaves ones with duplicates alone, and is idempotent', async () => {
    const first = await run()
    expect(first[CLEAN].action).toBe('replaced index')
    expect(first[DIRTY].action).toBe('skipped: duplicates')
    expect(await unique(CLEAN)).toBe(true)
    expect(await unique(DIRTY)).toBeUndefined()
    await expect(db.collection(CLEAN).insertOne({ name_lower: 'a' })).rejects.toMatchObject({ code: 11000 })
    expect((await run())[CLEAN].action).toBe('already unique')
  })
})

describe('migration 20261221-faction-history-left', () => {
  const names = {
    systemHistory: 'migration_test_system_history',
    factionHistory: 'migration_test_faction_history',
    factions: 'migration_test_factions',
  }
  let client
  let db
  const { ObjectId } = require('mongodb')
  const system = new ObjectId()
  const stays = { faction_id: new ObjectId(), name: 'Stays', name_lower: 'stays' }
  const leaves = { faction_id: new ObjectId(), name: 'Leaves', name_lower: 'leaves' }
  // Old system history without faction ids: found by name in the factions collection
  const oldLeaver = { name: 'Old Leaver', name_lower: 'old leaver' }
  const oldLeaverId = new ObjectId()
  const at = (day) => new Date(Date.UTC(2026, 11, day))

  beforeAll(async () => {
    loadEnv(path.join(__dirname, '..', '..'))
    const url = new URL(process.env.MONGO_URL)
    url.pathname = '/elite_bgs_test'
    client = new MongoClient(url.toString(), {
      auth: { username: process.env.MONGO_USER, password: process.env.MONGO_PASSWORD },
    })
    await client.connect()
    db = client.db()
    for (const name of Object.values(names))
      await db
        .collection(name)
        .drop()
        .catch(() => {})
    const record = (day, factions) => ({
      system_id: system,
      system_name: 'Home',
      system_name_lower: 'home',
      updated_at: at(day),
      updated_by: 'EDDN',
      factions,
    })
    await db
      .collection(names.systemHistory)
      .insertMany([
        record(3, [stays]),
        record(1, [stays, leaves, oldLeaver]),
        record(2, [stays, leaves]),
        record(4, [stays, leaves]),
      ])
    await db.collection(names.factions).insertOne({ _id: oldLeaverId, name: 'Old Leaver', name_lower: 'old leaver' })
    const entries = []
    for (let i = 0; i < 2500; i++) {
      entries.push({ faction_id: stays.faction_id, system_id: system, updated_at: at(1), systems: [{ name: 'Home' }] })
    }
    entries.push({ faction_id: stays.faction_id, system_id: system, updated_at: at(2) })
    await db.collection(names.factionHistory).insertMany(entries)
    await db.collection(names.factionHistory).createIndex({ 'systems.system_id': 1 })
  })

  afterAll(async () => {
    for (const name of Object.values(names))
      await db
        ?.collection(name)
        .drop()
        .catch(() => {})
    await client?.close()
  })

  const run = (opts) => factionHistoryLeft.up(db, { names, log: () => {}, ...opts })

  it('dry run changes nothing', async () => {
    const report = await run({ dryRun: true })
    expect(report.left).toEqual({ found: 2, written: 0, skippedUnknownFaction: 0 })
    expect(report.systems).toEqual({ matched: 2500, modified: 0, droppedIndexes: [] })
    expect(await db.collection(names.factionHistory).countDocuments({ left: true })).toBe(0)
  })

  it('writes a left entry each time a faction drops out, removes the lists, and is idempotent', async () => {
    const report = await run()
    expect(report.left).toEqual({ found: 2, written: 2, skippedUnknownFaction: 0 })
    expect(report.systems).toEqual({ matched: 2500, modified: 2500, droppedIndexes: ['systems.system_id_1'] })
    const left = await db
      .collection(names.factionHistory)
      .find({ left: true }, { projection: { _id: 0 } })
      .sort({ updated_at: 1 })
      .toArray()
    // Old Leaver dropped out at the day-2 update, Leaves at day 3 (and came back on day 4)
    expect(left).toEqual([
      expect.objectContaining({ faction_id: oldLeaverId, faction_name: 'Old Leaver', updated_at: at(2), influence: 0 }),
      expect.objectContaining({
        faction_id: leaves.faction_id,
        faction_name: 'Leaves',
        updated_at: at(3),
        system: 'Home',
      }),
    ])
    expect(await db.collection(names.factionHistory).countDocuments({ systems: { $exists: true } })).toBe(0)
    const indexes = (await db.collection(names.factionHistory).indexes()).map((i) => i.name)
    expect(indexes).toContain('faction_id_1_updated_at_1')

    const again = await run()
    expect(again.left).toEqual({ found: 2, written: 0, skippedUnknownFaction: 0 })
    expect(again.systems.matched).toBe(0)
    expect(await db.collection(names.factionHistory).countDocuments({ left: true })).toBe(2)
  })
})
