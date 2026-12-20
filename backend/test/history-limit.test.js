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

// History limits for factions and systems: entries recorded before the migration
// 20261221-faction-history-left still carry a `systems` list, which the API must never
// return, and a history list over MAX_HISTORY entries gets a 400 instead of a 500.

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import request from 'supertest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { startApp, stopApp } = require('./helpers/app')
const { MAX_HISTORY } = require('../modules/utilities/history_limit')

let ctx
let faction
let presence
let history

beforeAll(async () => {
  ctx = await startApp()
  vi.useFakeTimers({ toFake: ['Date'], now: ctx.now })
  const db = ctx.mongoose.connection.db
  history = db.collection('ebgshistoryfactionv5')
  faction = await db.collection('ebgsfactionv5').findOne({ 'faction_presence.0': { $exists: true } })
  presence = faction.faction_presence[0]
})

afterAll(async () => {
  vi.useRealTimers()
  await stopApp(ctx.mongoose)
})

const entry = (time, extra = {}) => ({
  faction_id: faction._id,
  faction_name: faction.name,
  faction_name_lower: faction.name_lower,
  system: presence.system_name,
  system_lower: presence.system_name_lower,
  system_id: presence.system_id,
  updated_at: new Date(time),
  updated_by: 'EDDN',
  state: 'none',
  influence: 0.1,
  happiness: '',
  active_states: [],
  pending_states: [],
  recovering_states: [],
  conflicts: [],
  __v: 0,
  ...extra,
})

const day = 24 * 60 * 60 * 1000

describe('faction history', () => {
  it('never returns the systems lists of an unmigrated database', async () => {
    const time = ctx.now.getTime() - day
    const { insertedId } = await history.insertOne(
      entry(time, { systems: [{ name: 'Somewhere', name_lower: 'somewhere' }] }),
    )
    try {
      const window = { timeMin: time - day, timeMax: ctx.now.getTime() }
      const responses = [
        await request(ctx.app)
          .get('/api/ebgs/v6/factions')
          .query({ name: faction.name, ...window }),
        await request(ctx.app).get('/api/ebgs/v6/factions').query({ name: faction.name, count: 5 }),
        await request(ctx.app)
          .get('/api/ebgs/v6/systems')
          .query({ name: presence.system_name, factionHistory: true, ...window }),
        await request(ctx.app)
          .get('/api/ebgs/v6/systems')
          .query({ name: presence.system_name, factionHistory: true, count: 5 }),
      ]
      for (const res of responses) {
        expect(res.status).toBe(200)
        const lists = [...(res.body.docs[0].history ?? []), ...(res.body.docs[0].faction_history ?? [])]
        expect(lists.some((e) => e._id === String(insertedId))).toBe(true)
        expect(JSON.stringify(res.body)).not.toContain('"systems":[')
      }
    } finally {
      await history.deleteOne({ _id: insertedId })
    }
  })

  it(`answers 400 for more than ${MAX_HISTORY} entries in one list`, async () => {
    const start = ctx.now.getTime() - 5 * day
    const entries = Array.from({ length: MAX_HISTORY + 1 }, (_, i) => entry(start + i * 1000, { many: true }))
    await history.insertMany(entries)
    try {
      const res = await request(ctx.app)
        .get('/api/ebgs/v6/factions')
        .query({ name: faction.name, timeMin: start, timeMax: ctx.now.getTime() })
      expect(res.status).toBe(400)
      expect(res.body.message).toBe(
        `More than ${MAX_HISTORY} history entries for ${faction.name}: use a shorter time window (timeMin, timeMax)`,
      )
      // The same window from the system's side
      const bySystem = await request(ctx.app)
        .get('/api/ebgs/v6/systems')
        .query({ name: presence.system_name, factionHistory: true, timeMin: start, timeMax: ctx.now.getTime() })
      expect(bySystem.status).toBe(400)
      // A window under the limit is fine
      const short = await request(ctx.app)
        .get('/api/ebgs/v6/factions')
        .query({ name: faction.name, timeMin: start, timeMax: start + 60 * 1000 })
      expect(short.status).toBe(200)
    } finally {
      await history.deleteMany({ many: true })
    }
  })
})
