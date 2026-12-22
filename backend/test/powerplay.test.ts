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

// The PowerPlay Boom lists (/api/ebgs/v6/powerplay/*) and the user's pledge (/auth/user/power).
// Each test arranges its own systems on top of the fixtures, for a power the fixtures leave out.

import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { json, type SystemId } from '@elitebgs/db'

import { checkResponse } from '../src/modules/openapi/index.ts'
import { type FixtureRow, type TestContext, loginAs, startApp, stopApp } from './helpers/app.ts'

let ctx: TestContext
const POWER = 'Denton Patreus'

beforeAll(async () => {
  ctx = await startApp()
  vi.useFakeTimers({ toFake: ['Date'], now: ctx.now })
})

afterAll(async () => {
  vi.useRealTimers()
  await stopApp()
})

/** Fixture systems with coordinates and a controlling faction, as the lists need. */
function systems(): FixtureRow[] {
  return ctx.fixtures.systems.filter((s) => s.x !== null && s.controlling_minor_faction_id)
}

function distance(a: FixtureRow, b: FixtureRow): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
}

/** Two different fixture systems whose distance apart is within (min, max]. */
function pairWithin(min: number, max: number, exclude: Set<string>): [FixtureRow, FixtureRow] {
  const candidates = systems().filter((s) => !exclude.has(s._id))
  for (const a of candidates) {
    for (const b of candidates) {
      const d = distance(a, b)
      if (a !== b && d > min && d <= max) return [a, b]
    }
  }
  throw new Error(`The fixtures have no two systems between ${String(min)} and ${String(max)} ly apart`)
}

async function setPowerplay(system: FixtureRow, values: Record<string, unknown>): Promise<void> {
  await ctx.db
    .updateTable('systems')
    .set({ powerplay_updated_at: ctx.now, ...values })
    .where('_id', '=', system._id as SystemId)
    .execute()
}

async function setControllerStates(system: FixtureRow, states: string[]): Promise<void> {
  await ctx.db
    .updateTable('faction_presence')
    .set({ active_states: json(states.map((state) => ({ state }))) })
    .where('system_id', '=', system._id as SystemId)
    .where('faction_id', '=', system.controlling_minor_faction_id)
    .execute()
}

async function get(url: string, power?: string) {
  const res = await request(ctx.app)
    .get(url)
    .query(power === undefined ? {} : { power })
  return res
}

describe('GET /api/ebgs/v6/powerplay/boom-acquisitions', () => {
  const url = '/api/ebgs/v6/powerplay/boom-acquisitions'

  it('lists unoccupied Boom systems within 20 ly of a Fortified or 30 ly of a Stronghold system', async () => {
    const used = new Set<string>()
    // A target 20 ly or less from a Fortified system
    const [fortified, near] = pairWithin(0, 20, used)
    used.add(fortified._id).add(near._id)
    // A target between 20 and 30 ly from a Stronghold: in reach of it, but not of a Fortified one
    const [stronghold, far] = pairWithin(20, 30, used)
    used.add(stronghold._id).add(far._id)
    await setPowerplay(fortified, { controlling_power: POWER, powerplay_state: 'fortified' })
    await setPowerplay(stronghold, { controlling_power: POWER, powerplay_state: 'stronghold' })
    for (const target of [near, far]) {
      await setPowerplay(target, {
        controlling_power: null,
        powerplay_state: 'unoccupied',
        powerplay_conflict_progress: json([
          { power: POWER, progress: 0.45 },
          { power: 'Edmund Mahon', progress: 0.31 },
        ]),
      })
    }
    await setControllerStates(near, ['boom', 'expansion'])
    await setControllerStates(far, ['civilliberty', 'boom'])

    const res = await get(url, POWER)
    expect(res.status).toBe(200)
    expect(checkResponse('listBoomAcquisitions', 200, res.body)).toBeNull()
    expect(res.body).toMatchObject({ power: POWER, fortifiedRange: 20, strongholdRange: 30 })
    expect(res.body.cycleStart).toMatch(/T07:00:00\.000Z$/)
    const listed = res.body.systems as { _id: string; supporting: { _id: string; distance: number } }[]
    const byId = new Map(listed.map((s) => [s._id, s]))
    expect(byId.get(near._id)).toMatchObject({
      name: near.name,
      progress: 0.45,
      contested: true,
      active_states: [{ state: 'boom' }, { state: 'expansion' }],
    })
    // The nearest supporting system, whichever kind it is
    expect(byId.get(near._id)?.supporting.distance).toBeLessThanOrEqual(20)
    expect(byId.get(far._id)?.supporting).toMatchObject({ _id: stronghold._id, state: 'stronghold' })
    const distances = listed.map((s) => s.supporting.distance)
    expect(distances).toEqual([...distances].sort((a, b) => a - b))

    // War beside the Boom takes it off the list
    await setControllerStates(near, ['boom', 'war'])
    const atWar = await get(url, POWER)
    expect((atWar.body.systems as { _id: string }[]).map((s) => s._id)).not.toContain(near._id)
  })

  it('leaves out a system a Fortified system is too far from to support', async () => {
    const [fortified, target] = pairWithin(20, 30, new Set())
    await ctx.db
      .updateTable('systems')
      .set({ controlling_power: null })
      .where('controlling_power', '=', POWER)
      .execute()
    await setPowerplay(fortified, { controlling_power: POWER, powerplay_state: 'fortified' })
    await setPowerplay(target, { controlling_power: null, powerplay_state: 'unoccupied' })
    await setControllerStates(target, ['boom'])
    const res = await get(url, POWER)
    expect(res.status).toBe(200)
    expect((res.body.systems as { _id: string }[]).map((s) => s._id)).not.toContain(target._id)
  })

  it('needs one of the powers', async () => {
    expect((await get(url)).status).toBe(400)
    expect((await get(url, 'Nobody')).status).toBe(400)
  })
})

describe('GET /api/ebgs/v6/powerplay/boom-reinforcements', () => {
  const url = '/api/ebgs/v6/powerplay/boom-reinforcements'

  it("lists the power's Boom systems, Exploited, then Fortified, then Stronghold", async () => {
    await ctx.db
      .updateTable('systems')
      .set({ controlling_power: null })
      .where('controlling_power', '=', POWER)
      .execute()
    const [stronghold, exploited, fortified, atWar, other] = systems()
    if (!stronghold || !exploited || !fortified || !atWar || !other) throw new Error('Too few fixture systems')
    const control = { controlling_power: POWER, powerplay_reinforcement: 1200, powerplay_undermining: 300 }
    await setPowerplay(stronghold, { ...control, powerplay_state: 'stronghold' })
    await setPowerplay(exploited, { ...control, powerplay_state: 'exploited' })
    await setPowerplay(fortified, { ...control, powerplay_state: 'fortified' })
    await setPowerplay(atWar, { ...control, powerplay_state: 'fortified' })
    await setPowerplay(other, { controlling_power: 'Edmund Mahon', powerplay_state: 'exploited' })
    for (const system of [stronghold, exploited, other]) await setControllerStates(system, ['boom'])
    await setControllerStates(fortified, ['boom', 'expansion', 'civilliberty'])
    await setControllerStates(atWar, ['boom', 'war'])

    const res = await get(url, POWER)
    expect(res.status).toBe(200)
    expect(checkResponse('listBoomReinforcements', 200, res.body)).toBeNull()
    const listed = res.body.systems as { _id: string; state: string }[]
    expect(listed.map((s) => [s._id, s.state])).toEqual([
      [exploited._id, 'exploited'],
      [fortified._id, 'fortified'],
      [stronghold._id, 'stronghold'],
    ])
    expect(res.body.systems[0]).toMatchObject({
      name: exploited.name,
      controlling_faction: { _id: exploited.controlling_minor_faction_id },
      reinforcement: 1200,
      undermining: 300,
    })
  })

  it('needs one of the powers', async () => {
    expect((await get(url, 'aisling duval')).status).toBe(400)
  })
})

describe('PUT /auth/user/power', () => {
  const url = '/auth/user/power'

  it('saves the pledge with the account, and clears it', async () => {
    const { cookie } = await loginAs(ctx.db)
    const pledge = await request(ctx.app).put(url).set('Cookie', cookie).send({ power: 'Aisling Duval' })
    expect(pledge.body).toBe(true)
    expect((await request(ctx.app).get('/auth/user').set('Cookie', cookie)).body.power).toBe('Aisling Duval')
    const clear = await request(ctx.app).put(url).set('Cookie', cookie).send({ power: null })
    expect(clear.body).toBe(true)
    expect((await request(ctx.app).get('/auth/user').set('Cookie', cookie)).body.power).toBeNull()
  })

  it('refuses a name that is not a power, and a missing one', async () => {
    const { cookie } = await loginAs(ctx.db)
    for (const body of [{ power: 'Nobody' }, { power: 42 }, {}]) {
      expect((await request(ctx.app).put(url).set('Cookie', cookie).send(body)).body).toBe(false)
    }
    expect((await request(ctx.app).get('/auth/user').set('Cookie', cookie)).body.power).toBeNull()
  })

  it('refuses a pledge from another site, or not as JSON (CSRF)', async () => {
    const { cookie } = await loginAs(ctx.db)
    const put = () => request(ctx.app).put(url).set('Cookie', cookie)
    expect((await put().set('Sec-Fetch-Site', 'cross-site').send({ power: 'Aisling Duval' })).status).toBe(403)
    expect((await put().set('Origin', 'https://evil.example').send({ power: 'Aisling Duval' })).status).toBe(403)
    expect((await put().type('form').send('power=Aisling%20Duval')).status).toBe(415)
    expect((await request(ctx.app).get('/auth/user').set('Cookie', cookie)).body.power).toBeNull()
  })

  it('needs a logged-in user who is not banned', async () => {
    expect((await request(ctx.app).put(url).send({ power: 'Aisling Duval' })).status).toBe(401)
    const { cookie } = await loginAs(ctx.db, { access: 'BANNED' })
    expect((await request(ctx.app).put(url).set('Cookie', cookie).send({ power: 'Aisling Duval' })).status).toBe(403)
  })
})
