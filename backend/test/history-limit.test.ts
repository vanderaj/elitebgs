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

// Faction history through the API: entries written when a faction leaves a system come
// back with `left: true`, and a history list over MAX_HISTORY entries gets a 400 instead
// of a 500.

import type { Insertable } from 'kysely'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import type { Database, FactionId, SystemId } from '@elitebgs/db'

import { MAX_HISTORY } from '../src/modules/utilities/history_limit.ts'
import { type TestContext, startApp, stopApp } from './helpers/app.ts'

let ctx: TestContext
let faction: { _id: FactionId; name: string }
let presence: { system_id: SystemId; system_name: string | null; system_name_lower: string | null }

beforeAll(async () => {
  ctx = await startApp()
  vi.useFakeTimers({ toFake: ['Date'], now: ctx.now })
  const found = await ctx.db
    .selectFrom('faction_presence as p')
    .innerJoin('factions as f', 'f._id', 'p.faction_id')
    .select(['f._id', 'f.name', 'p.system_id', 'p.system_name', 'p.system_name_lower'])
    .orderBy('p.position')
    .limit(1)
    .executeTakeFirstOrThrow()
  faction = { _id: found._id, name: found.name }
  presence = { system_id: found.system_id, system_name: found.system_name, system_name_lower: found.system_name_lower }
})

afterAll(async () => {
  vi.useRealTimers()
  await stopApp()
})

const entry = (time: number, extra: Partial<Insertable<Database['faction_history']>> = {}) => ({
  faction_id: faction._id,
  system_id: presence.system_id,
  system: presence.system_name,
  system_lower: presence.system_name_lower,
  updated_at: new Date(time),
  updated_by: 'Test',
  state: 'none',
  influence: 0.1,
  happiness: '',
  ...extra,
})

const day = 24 * 60 * 60 * 1000

describe('faction history', () => {
  it('returns the entry written when a faction left a system', async () => {
    const time = ctx.now.getTime() - day
    const { _id } = await ctx.db
      .insertInto('faction_history')
      .values(entry(time, { influence: 0, left: true }))
      .returning('_id')
      .executeTakeFirstOrThrow()
    try {
      const window = { timeMin: time - day, timeMax: ctx.now.getTime() }
      const responses = [
        await request(ctx.app)
          .get('/api/ebgs/v6/factions')
          .query({ name: faction.name, ...window }),
        await request(ctx.app)
          .get('/api/ebgs/v6/systems')
          .query({ name: presence.system_name, factionHistory: true, ...window }),
      ]
      for (const res of responses) {
        expect(res.status).toBe(200)
        const lists = [...(res.body.docs[0].history ?? []), ...(res.body.docs[0].faction_history ?? [])]
        expect(lists.find((e: { _id: string }) => e._id === _id)).toMatchObject({ left: true, influence: 0 })
        // Entries recorded while present carry no `left` field
        expect(lists.filter((e: { left?: boolean }) => e.left === undefined).length).toBeGreaterThan(0)
      }
    } finally {
      await ctx.db.deleteFrom('faction_history').where('_id', '=', _id).execute()
    }
  })

  it(`answers 400 for more than ${String(MAX_HISTORY)} entries in one list`, async () => {
    const start = ctx.now.getTime() - 5 * day
    const entries = Array.from({ length: MAX_HISTORY + 1 }, (_, i) => entry(start + i * 1000, { updated_by: 'many' }))
    for (let i = 0; i < entries.length; i += 1000) {
      await ctx.db
        .insertInto('faction_history')
        .values(entries.slice(i, i + 1000))
        .execute()
    }
    try {
      const res = await request(ctx.app)
        .get('/api/ebgs/v6/factions')
        .query({ name: faction.name, timeMin: start, timeMax: ctx.now.getTime() })
      expect(res.status).toBe(400)
      expect(res.body.message).toBe(
        `More than ${String(MAX_HISTORY)} history entries for ${faction.name}: use a shorter time window (timeMin, timeMax)`,
      )
      // The same window from the system's side
      const bySystem = await request(ctx.app)
        .get('/api/ebgs/v6/systems')
        .query({ name: presence.system_name, factionHistory: true, timeMin: start, timeMax: ctx.now.getTime() })
      expect(bySystem.status).toBe(400)
      // A chart image of that window gets the same answer, not a 500
      const chart = await request(ctx.app)
        .get('/api/chartgenerator/factions/influence')
        .query({ name: faction.name, timeMin: start, timeMax: ctx.now.getTime(), format: 'svg' })
      expect(chart.status).toBe(400)
      expect(chart.body.message).toMatch(/^More than/)
      // A window under the limit is fine
      const short = await request(ctx.app)
        .get('/api/ebgs/v6/factions')
        .query({ name: faction.name, timeMin: start, timeMax: start + 60 * 1000 })
      expect(short.status).toBe(200)
    } finally {
      await ctx.db.deleteFrom('faction_history').where('updated_by', '=', 'many').execute()
    }
  })
})
