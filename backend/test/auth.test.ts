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

import { sql } from 'kysely'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import type { UserId } from '@elitebgs/db'

import { type TestContext, loginAs, startApp, stopApp } from './helpers/app.ts'

let ctx: TestContext

/** The stored users row, or undefined once deleted. */
const storedUser = (id: UserId) => ctx.db.selectFrom('users').selectAll().where('_id', '=', id).executeTakeFirst()

beforeAll(async () => {
  ctx = await startApp()
  vi.useFakeTimers({ toFake: ['Date'], now: ctx.now })
})

afterAll(async () => {
  vi.useRealTimers()
  await stopApp()
})

describe('anonymous access', () => {
  it('reports not logged in', async () => {
    const res = await request(ctx.app).get('/auth/check')
    expect(res.status).toBe(200)
    expect(res.body).toBe(false)
  })

  it('returns no user profile', async () => {
    const res = await request(ctx.app).get('/auth/user')
    expect(res.status).toMatchInlineSnapshot(`200`)
  })

  it('cannot list users', async () => {
    const res = await request(ctx.app).get('/frontend/users')
    expect(res.status).toBe(401)
  })

  it('cannot change monitored factions or delete accounts', async () => {
    const post = await request(ctx.app).post('/auth/user/monitor/factions').send({ factions: 'x' })
    expect(post.status).toBe(401)
    const del = await request(ctx.app).delete('/auth/user/delete').query({ userid: '000000000000000000000000' })
    expect(del.status).toBe(401)
  })

  it('cannot update users', async () => {
    const res = await request(ctx.app)
      .put('/frontend/users')
      .send({ _id: 'x', username: 'x', discriminator: 'x', access: 'ADMIN' })
    expect(res.status).toBe(401)
  })
})

describe('logged-in user', () => {
  it('is reported as logged in', async () => {
    const { cookie } = await loginAs(ctx.db)
    const res = await request(ctx.app).get('/auth/check').set('Cookie', cookie)
    expect(res.body).toBe(true)
  })

  it('is logged out by a POST to /auth/logout, and not by a link', async () => {
    const { cookie } = await loginAs(ctx.db)
    expect((await request(ctx.app).get('/auth/logout').set('Cookie', cookie)).status).toBe(404)
    expect((await request(ctx.app).get('/auth/check').set('Cookie', cookie)).body).toBe(true)
    const out = await request(ctx.app).post('/auth/logout').set('Cookie', cookie)
    expect(out.body).toBe(true)
    const check = await request(ctx.app).get('/auth/check').set('Cookie', cookie)
    expect(check.body).toBe(false)
  })

  it('cannot list users without admin access', async () => {
    const { cookie } = await loginAs(ctx.db)
    const res = await request(ctx.app).get('/frontend/users').set('Cookie', cookie)
    expect(res.status).toBe(403)
  })

  it('cannot see the services’ health without admin access', async () => {
    const { cookie } = await loginAs(ctx.db)
    expect((await request(ctx.app).get('/frontend/health').set('Cookie', cookie)).status).toBe(403)
    expect((await request(ctx.app).get('/frontend/health')).status).toBe(401)
  })

  it('cannot grant itself admin access', async () => {
    const { cookie, user } = await loginAs(ctx.db)
    await request(ctx.app)
      .put('/frontend/users')
      .set('Cookie', cookie)
      .send({ _id: user._id, username: user.username, discriminator: user.discriminator, access: 'ADMIN' })
    const stored = await storedUser(user._id)
    expect(stored?.access).toBe('NORMAL')
  })

  it('ignores form-encoded bodies, so cross-site forms cannot change the account', async () => {
    const { cookie, user } = await loginAs(ctx.db)
    const faction = await ctx.db.selectFrom('factions').select('_id').limit(1).executeTakeFirstOrThrow()
    await request(ctx.app)
      .post('/auth/user/monitor/factions')
      .set('Cookie', cookie)
      .type('form')
      .send({ factions: faction._id })
    expect((await storedUser(user._id))?.factions).toHaveLength(0)

    await request(ctx.app).post('/auth/user/monitor/factions').set('Cookie', cookie).send({ factions: faction._id })
    expect((await storedUser(user._id))?.factions).toHaveLength(1)
  })

  it('answers false once for a malformed monitor request, rather than claiming success', async () => {
    const { cookie } = await loginAs(ctx.db)
    const tooMany = Array.from({ length: 101 }, () => '0123456789abcdef01234567').join(',')
    for (const body of [
      {},
      { factions: '' },
      { factions: ['a', 'b'] },
      { factions: 'not-an-id' },
      { factions: tooMany },
    ]) {
      const res = await request(ctx.app).post('/auth/user/monitor/factions').set('Cookie', cookie).send(body)
      expect(res.status).toBe(200)
      expect(res.body).toBe(false)
    }
  })

  it('monitors a faction and a system as the website asks, and lists them on the user', async () => {
    const { cookie, user } = await loginAs(ctx.db)
    const faction = await ctx.db.selectFrom('factions').select(['_id', 'name']).limit(1).executeTakeFirstOrThrow()
    const system = await ctx.db.selectFrom('systems').select(['_id', 'name']).limit(1).executeTakeFirstOrThrow()
    for (const [list, id] of [
      ['factions', faction._id],
      ['systems', system._id],
    ] as const) {
      const res = await request(ctx.app)
        .post(`/auth/user/monitor/${list}`)
        .set('Cookie', cookie)
        .send({ [list]: id })
      expect(res.body).toBe(true)
    }
    const stored = await storedUser(user._id)
    expect(stored?.factions.map((f) => f.name)).toEqual([faction.name])
    expect(stored?.systems.map((s) => s.name)).toEqual([system.name])
    const me = await request(ctx.app).get('/auth/user').set('Cookie', cookie)
    expect((me.body as { factions: { id: string }[] }).factions.map((f) => f.id)).toEqual([faction._id])

    // And stops monitoring each, as the website asks
    for (const [list, param, id] of [
      ['factions', 'faction', faction._id],
      ['systems', 'system', system._id],
    ] as const) {
      const res = await request(ctx.app)
        .delete(`/auth/user/monitor/${list}`)
        .set('Cookie', cookie)
        .query({ [param]: id })
      expect(res.body).toBe(true)
    }
    const after = await storedUser(user._id)
    expect([after?.factions, after?.systems]).toEqual([[], []])
  })

  it('hides systems of a monitored faction, lists them on the user, and shows them again', async () => {
    const { cookie, user } = await loginAs(ctx.db)
    const factions = ctx.db.selectFrom('factions').select(['_id', 'name']).orderBy('_id')
    const faction = await factions.limit(1).executeTakeFirstOrThrow()
    const other = await factions.offset(1).limit(1).executeTakeFirstOrThrow()
    const ids = (await ctx.db.selectFrom('systems').select('_id').orderBy('_id').limit(2).execute()).map((s) => s._id)
    const put = (body: object) =>
      request(ctx.app).put('/auth/user/monitor/factions/hidden').set('Cookie', cookie).send(body)
    for (const f of [faction, other]) {
      await request(ctx.app).post('/auth/user/monitor/factions').set('Cookie', cookie).send({ factions: f._id })
    }

    // The same id twice is kept once; the other faction is left alone
    expect((await put({ faction: faction._id, systems: [...ids, ...ids.slice(0, 1)] })).body).toBe(true)
    let stored = await storedUser(user._id)
    expect(stored?.factions.map((f) => [f.name, f.hidden_systems])).toEqual([
      [faction.name, ids],
      [other.name, undefined],
    ])
    const me = await request(ctx.app).get('/auth/user').set('Cookie', cookie)
    expect((me.body as { factions: { hidden_systems?: string[] }[] }).factions.at(0)?.hidden_systems).toEqual(ids)

    // Monitoring the faction again keeps the choice
    await request(ctx.app).post('/auth/user/monitor/factions').set('Cookie', cookie).send({ factions: faction._id })
    expect((await storedUser(user._id))?.factions.map((f) => f.hidden_systems)).toEqual([ids, undefined])

    // An empty list shows them all again
    expect((await put({ faction: faction._id, systems: [] })).body).toBe(true)
    stored = await storedUser(user._id)
    expect(stored?.factions.at(0)).not.toHaveProperty('hidden_systems')
  })

  it('refuses to hide systems of a faction it does not monitor, or with a malformed body', async () => {
    const { cookie, user } = await loginAs(ctx.db)
    const faction = await ctx.db.selectFrom('factions').select('_id').limit(1).executeTakeFirstOrThrow()
    const system = await ctx.db.selectFrom('systems').select('_id').limit(1).executeTakeFirstOrThrow()
    const put = (body: object) =>
      request(ctx.app).put('/auth/user/monitor/factions/hidden').set('Cookie', cookie).send(body)
    expect((await put({ faction: faction._id, systems: [system._id] })).body).toBe(false)
    await request(ctx.app).post('/auth/user/monitor/factions').set('Cookie', cookie).send({ factions: faction._id })
    const tooMany = Array.from({ length: 3001 }, () => system._id)
    for (const body of [
      {},
      { faction: faction._id },
      { faction: faction._id, systems: system._id },
      { faction: faction._id, systems: ['not-an-id'] },
      { faction: faction._id, systems: [42] },
      { faction: 'not-an-id', systems: [] },
      { faction: faction._id, systems: tooMany },
    ]) {
      const res = await put(body)
      expect(res.status).toBe(200)
      expect(res.body).toBe(false)
    }
    // Cross-site forms can send only form or plain-text bodies: refused (CSRF)
    for (const type of ['form', 'text']) {
      const res = await request(ctx.app)
        .put('/auth/user/monitor/factions/hidden')
        .set('Cookie', cookie)
        .type(type)
        .send(
          type === 'form'
            ? `faction=${faction._id}&systems=${system._id}`
            : JSON.stringify({ faction: faction._id, systems: [system._id] }),
        )
      expect(res.status).toBe(415)
    }
    expect((await storedUser(user._id))?.factions.at(0)).not.toHaveProperty('hidden_systems')
  })

  it('sets the factions its squadron supports and works against, primary first, and lists them on the user', async () => {
    const { cookie, user } = await loginAs(ctx.db)
    const factions = await ctx.db.selectFrom('factions').select(['_id', 'name']).orderBy('_id').limit(4).execute()
    const [primary, ally, enemy, other] = factions.map((f) => f._id)
    const put = (body: object) => request(ctx.app).put('/auth/user/squadron').set('Cookie', cookie).send(body)

    // The primary listed among the others too is kept once, ahead of them; repeats are dropped
    expect((await put({ primary, supported: [ally, primary, ally], enemies: [enemy, enemy] })).body).toBe(true)
    let stored = await storedUser(user._id)
    expect(stored?.supported_factions).toEqual([
      { id: primary, name: factions[0]?.name, name_lower: factions[0]?.name.toLowerCase(), primary: true },
      { id: ally, name: factions[1]?.name, name_lower: factions[1]?.name.toLowerCase() },
    ])
    expect(stored?.enemy_factions.map((f) => f.id)).toEqual([enemy])
    const me = await request(ctx.app).get('/auth/user').set('Cookie', cookie)
    expect((me.body as { enemy_factions: { id: string }[] }).enemy_factions.map((f) => f.id)).toEqual([enemy])

    // Replacing the lists: no primary, one faction moved to the other side
    expect((await put({ primary: null, supported: [other], enemies: [primary] })).body).toBe(true)
    stored = await storedUser(user._id)
    expect(stored?.supported_factions.map((f) => [f.id, f.primary])).toEqual([[other, undefined]])
    expect(stored?.enemy_factions.map((f) => f.id)).toEqual([primary])

    // And cleared
    expect((await put({ primary: null, supported: [], enemies: [] })).body).toBe(true)
    stored = await storedUser(user._id)
    expect([stored?.supported_factions, stored?.enemy_factions]).toEqual([[], []])
  })

  it('refuses a squadron with a faction on both sides, too many factions, unknown ids or a malformed body', async () => {
    const { cookie, user } = await loginAs(ctx.db)
    const ids = (await ctx.db.selectFrom('factions').select('_id').orderBy('_id').limit(12).execute()).map((f) => f._id)
    const [first, second] = ids
    const unknown = 'ffffffffffffffffffffffff'
    const put = (body: object) => request(ctx.app).put('/auth/user/squadron').set('Cookie', cookie).send(body)
    for (const body of [
      {},
      { primary: null, supported: [] },
      { primary: first, supported: [], enemies: [first] },
      { primary: null, supported: [first], enemies: [first] },
      { primary: null, supported: ids.slice(0, 11), enemies: [] },
      { primary: null, supported: [], enemies: ids.slice(0, 11) },
      { primary: null, supported: [unknown], enemies: [] },
      { primary: unknown, supported: [], enemies: [] },
      { primary: 'not-an-id', supported: [], enemies: [] },
      { primary: 42, supported: [], enemies: [] },
      { primary: null, supported: first, enemies: [] },
      { primary: null, supported: [42], enemies: [] },
    ]) {
      const res = await put(body)
      expect(res.status).toBe(200)
      expect(res.body).toBe(false)
    }
    // A primary and ten more is the most
    expect((await put({ primary: ids[11], supported: ids.slice(0, 10), enemies: [] })).body).toBe(true)
    expect((await storedUser(user._id))?.supported_factions).toHaveLength(11)
    // Cross-site forms can send only form or plain-text bodies: refused (CSRF)
    const form = await request(ctx.app)
      .put('/auth/user/squadron')
      .set('Cookie', cookie)
      .type('form')
      .send(`primary=${second ?? ''}`)
    expect(form.status).toBe(415)
  })

  it('can delete its own account but not another', async () => {
    const { user: other } = await loginAs(ctx.db)
    const { cookie, user } = await loginAs(ctx.db)
    const denied = await request(ctx.app).delete('/auth/user/delete').set('Cookie', cookie).query({ userid: other._id })
    expect(denied.status).toBe(403)
    expect(await storedUser(other._id)).toBeDefined()
    const ok = await request(ctx.app).delete('/auth/user/delete').set('Cookie', cookie).query({ userid: user._id })
    expect(ok.body).toBe(true)
    expect(await storedUser(user._id)).toBeUndefined()
  })

  it('is logged out everywhere once its account is deleted', async () => {
    const { cookie, user } = await loginAs(ctx.db)
    const { cookie: phone } = await loginAs(ctx.db, { id: user.id, reuse: true })
    const { cookie: bystander } = await loginAs(ctx.db)
    const res = await request(ctx.app).delete('/auth/user/delete').set('Cookie', cookie).query({ userid: user._id })
    expect(res.body).toBe(true)
    expect(String(res.headers['set-cookie'])).toMatch(/__Host-EliteBGS=;.*Secure/)
    const left = await ctx.db
      .selectFrom('sessions')
      .select('sid')
      .where(sql<string>`sess -> 'passport' ->> 'user'`, '=', user.id)
      .execute()
    expect(left).toHaveLength(0)
    for (const c of [cookie, phone]) {
      expect((await request(ctx.app).get('/auth/check').set('Cookie', c)).body).toBe(false)
    }
    expect((await request(ctx.app).get('/auth/check').set('Cookie', bystander)).body).toBe(true)
  })

  it('cannot change what it monitors while banned, but can delete its account', async () => {
    const { cookie, user } = await loginAs(ctx.db, { access: 'BANNED' })
    const monitor = await request(ctx.app)
      .post('/auth/user/monitor/factions')
      .set('Cookie', cookie)
      .send({ factions: '0123456789abcdef01234567' })
    expect(monitor.status).toBe(403)
    const unmonitor = await request(ctx.app)
      .delete('/auth/user/monitor/systems')
      .set('Cookie', cookie)
      .query({ system: '0123456789abcdef01234567' })
    expect(unmonitor.status).toBe(403)
    const squadron = await request(ctx.app)
      .put('/auth/user/squadron')
      .set('Cookie', cookie)
      .send({ primary: null, supported: [], enemies: [] })
    expect(squadron.status).toBe(403)
    const deleted = await request(ctx.app).delete('/auth/user/delete').set('Cookie', cookie).query({ userid: user._id })
    expect(deleted.body).toBe(true)
  })

  it('answers false for a malformed or unknown account id', async () => {
    const { cookie } = await loginAs(ctx.db, { access: 'ADMIN' })
    for (const userid of ['not-an-id', '0123456789abcdef01234567']) {
      const res = await request(ctx.app).delete('/auth/user/delete').set('Cookie', cookie).query({ userid })
      expect(res.status).toBe(200)
      expect(res.body).toBe(false)
    }
  })
})

describe('admin user', () => {
  it('can change another user, but only allowed fields', async () => {
    const { user } = await loginAs(ctx.db)
    const { cookie } = await loginAs(ctx.db, { access: 'ADMIN' })
    const res = await request(ctx.app).put('/frontend/users').set('Cookie', cookie).send({
      _id: user._id,
      username: 'Renamed',
      discriminator: user.discriminator,
      access: 'BANNED',
      id: 'spoofed-discord-id',
      $where: 'sleep(1000)',
    })
    expect(res.body).toBe(true)
    const stored = await storedUser(user._id)
    expect(stored).toMatchObject({ username: 'Renamed', access: 'BANNED', id: user.id })
  })

  it('rejects updates with an invalid id or shape', async () => {
    const { cookie } = await loginAs(ctx.db, { access: 'ADMIN' })
    const bad = [
      { _id: { $ne: null }, username: 'x', discriminator: 'x', access: 'NORMAL' },
      {
        _id: '0123456789abcdef01234567',
        username: 'x',
        discriminator: 'x',
        access: 'NORMAL',
        factions: [{ name: 'A', name_lower: 'b' }],
      },
      { _id: '0123456789abcdef01234567', username: { $gt: '' }, discriminator: 'x', access: 'NORMAL' },
    ]
    for (const body of bad) {
      const res = await request(ctx.app).put('/frontend/users').set('Cookie', cookie).send(body)
      expect(res.body).toBe(false)
    }
  })

  it('can list users', async () => {
    const { cookie } = await loginAs(ctx.db, { access: 'ADMIN' })
    const res = await request(ctx.app).get('/frontend/users').set('Cookie', cookie)
    expect(res.status).toBe(200)
    expect(res.body.docs.length).toBeGreaterThan(0)
    // The admin page reads docs and total; keep the old paginate shape.
    expect(Object.keys(res.body).sort()).toEqual(['docs', 'limit', 'page', 'pages', 'total'])
    expect(res.body).toMatchObject({ limit: 10, page: 1, total: expect.any(Number), pages: expect.any(Number) })
  })

  it("can delete another account, which ends that user's sessions", async () => {
    const { cookie: theirs, user } = await loginAs(ctx.db)
    const { cookie } = await loginAs(ctx.db, { access: 'ADMIN' })
    const res = await request(ctx.app).delete('/auth/user/delete').set('Cookie', cookie).query({ userid: user._id })
    expect(res.body).toBe(true)
    expect(res.headers['set-cookie']).toBeUndefined()
    expect((await request(ctx.app).get('/auth/check').set('Cookie', theirs)).body).toBe(false)
    expect((await request(ctx.app).get('/auth/check').set('Cookie', cookie)).body).toBe(true)
  })

  it('rejects a malformed user list query', async () => {
    const { cookie } = await loginAs(ctx.db, { access: 'ADMIN' })
    for (const query of ['id=nope', 'beginsWith=a&beginsWith=b', 'page=0', 'page=x', 'limit=20', 'limit=10&limit=25']) {
      const res = await request(ctx.app).get(`/frontend/users?${query}`).set('Cookie', cookie)
      expect(res.status, query).toBe(400)
    }
    const found = await request(ctx.app).get('/frontend/users?beginsWith=test&page=1').set('Cookie', cookie)
    expect(found.status).toBe(200)
    const larger = await request(ctx.app).get('/frontend/users?limit=25').set('Cookie', cookie)
    expect(larger.status).toBe(200)
    expect(larger.body.limit).toBe(25)
  })

  it('sees every service’s health, with the backend’s own and how many are signed in', async () => {
    const { cookie } = await loginAs(ctx.db, { access: 'ADMIN' })
    const res = await request(ctx.app).get('/frontend/health').set('Cookie', cookie)
    expect(res.status).toBe(200)
    expect(res.headers['cache-control']).toBe('no-store')
    const services = res.body.services as { name: string; status: string; details?: Record<string, unknown> }[]
    expect(services.map((s) => [s.name, s.status])).toEqual([
      ['Backend', 'up'],
      // Nothing listens where the tests point them
      ['EDDN listener', 'unreachable'],
      ['Tick listener', 'unreachable'],
      ['Guild bot', 'unreachable'],
      ['MCP server', 'unreachable'],
    ])
    expect(services[0]?.details).toMatchObject({ database: 'up', redis: 'disabled', version: '9.0.0' })
    expect(services[0]?.details?.signedInSessions).toBeGreaterThanOrEqual(1)
  })
})

describe('rate limiting', () => {
  it('limits account routes per client IP, separately from the public API', async () => {
    const first = await request(ctx.app).get('/auth/check').set('X-Forwarded-For', '203.0.113.7')
    const second = await request(ctx.app).get('/auth/check').set('X-Forwarded-For', '203.0.113.7')
    const other = await request(ctx.app).get('/auth/check').set('X-Forwarded-For', '203.0.113.8')
    const remaining = (res: request.Response) => Number(/r=(\d+)/.exec(String(res.headers.ratelimit))?.[1])
    expect(remaining(second)).toBe(remaining(first) - 1)
    expect(remaining(other)).toBe(remaining(first))

    // The public API has its own quota, so account traffic does not use it up
    const api = await request(ctx.app).get('/api/ebgs/v6/ticks').set('X-Forwarded-For', '203.0.113.7')
    expect(api.headers['ratelimit-policy']).toMatch(/^"api"; q=\d+; w=60/)
    expect(remaining(api)).toBe(Number(/q=(\d+)/.exec(String(api.headers['ratelimit-policy']))?.[1]) - 1)
  })
})
