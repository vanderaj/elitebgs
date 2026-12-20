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

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import request from 'supertest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { startApp, stopApp, loginAs } = require('./helpers/app')

let ctx

beforeAll(async () => {
  ctx = await startApp()
  vi.useFakeTimers({ toFake: ['Date'], now: ctx.now })
})

afterAll(async () => {
  vi.useRealTimers()
  await stopApp(ctx.mongoose)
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
    const { cookie } = await loginAs(ctx.mongoose)
    const res = await request(ctx.app).get('/auth/check').set('Cookie', cookie)
    expect(res.body).toBe(true)
  })

  it('is logged out by /auth/logout', async () => {
    const { cookie } = await loginAs(ctx.mongoose)
    const out = await request(ctx.app).get('/auth/logout').set('Cookie', cookie)
    expect(out.status).toBe(302)
    const check = await request(ctx.app).get('/auth/check').set('Cookie', cookie)
    expect(check.body).toBe(false)
  })

  it('cannot list users without admin access', async () => {
    const { cookie } = await loginAs(ctx.mongoose)
    const res = await request(ctx.app).get('/frontend/users').set('Cookie', cookie)
    expect(res.status).toBe(403)
  })

  it('cannot grant itself admin access', async () => {
    const { cookie, user } = await loginAs(ctx.mongoose)
    await request(ctx.app)
      .put('/frontend/users')
      .set('Cookie', cookie)
      .send({ _id: user._id.toString(), username: user.username, discriminator: user.discriminator, access: 'ADMIN' })
    const stored = await ctx.mongoose.connection.db.collection('ebgsusers').findOne({ _id: user._id })
    expect(stored.access).toBe('NORMAL')
  })

  it('ignores form-encoded bodies, so cross-site forms cannot change the account', async () => {
    const { cookie, user } = await loginAs(ctx.mongoose)
    const faction = await ctx.mongoose.connection.db.collection('ebgsfactionv5').findOne({})
    const users = ctx.mongoose.connection.db.collection('ebgsusers')
    await request(ctx.app)
      .post('/auth/user/monitor/factions')
      .set('Cookie', cookie)
      .type('form')
      .send({ factions: faction._id.toString() })
    expect((await users.findOne({ _id: user._id })).factions).toHaveLength(0)

    await request(ctx.app)
      .post('/auth/user/monitor/factions')
      .set('Cookie', cookie)
      .send({ factions: faction._id.toString() })
    expect((await users.findOne({ _id: user._id })).factions).toHaveLength(1)
  })

  it('answers false once for a malformed monitor request', async () => {
    const { cookie } = await loginAs(ctx.mongoose)
    for (const body of [{}, { factions: ['a', 'b'] }, { factions: 'not-an-id' }]) {
      const res = await request(ctx.app).post('/auth/user/monitor/factions').set('Cookie', cookie).send(body)
      expect(res.status).toBe(200)
      expect(res.body).toBe(body.factions === 'not-an-id' ? false : true)
    }
  })

  it('can delete its own account but not another', async () => {
    const { user: other } = await loginAs(ctx.mongoose)
    const { cookie, user } = await loginAs(ctx.mongoose)
    const users = ctx.mongoose.connection.db.collection('ebgsusers')
    const denied = await request(ctx.app)
      .delete('/auth/user/delete')
      .set('Cookie', cookie)
      .query({ userid: other._id.toString() })
    expect(denied.status).toBe(403)
    expect(await users.findOne({ _id: other._id })).not.toBeNull()
    const ok = await request(ctx.app)
      .delete('/auth/user/delete')
      .set('Cookie', cookie)
      .query({ userid: user._id.toString() })
    expect(ok.body).toBe(true)
    expect(await users.findOne({ _id: user._id })).toBeNull()
  })

  it('is logged out everywhere once its account is deleted', async () => {
    const { cookie, user } = await loginAs(ctx.mongoose)
    const { cookie: phone } = await loginAs(ctx.mongoose, { id: user.id, reuse: true })
    const { cookie: bystander } = await loginAs(ctx.mongoose)
    const res = await request(ctx.app)
      .delete('/auth/user/delete')
      .set('Cookie', cookie)
      .query({ userid: user._id.toString() })
    expect(res.body).toBe(true)
    expect(res.headers['set-cookie']?.join()).toMatch(/EliteBGS=;/)
    const sessions = ctx.mongoose.connection.db.collection('sessions')
    expect(await sessions.countDocuments({ session: { $regex: `"user":"${user.id}"` } })).toBe(0)
    for (const c of [cookie, phone]) {
      expect((await request(ctx.app).get('/auth/check').set('Cookie', c)).body).toBe(false)
    }
    expect((await request(ctx.app).get('/auth/check').set('Cookie', bystander)).body).toBe(true)
  })

  it('cannot change what it monitors while banned, but can delete its account', async () => {
    const { cookie, user } = await loginAs(ctx.mongoose, { access: 'BANNED' })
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
    const deleted = await request(ctx.app)
      .delete('/auth/user/delete')
      .set('Cookie', cookie)
      .query({ userid: user._id.toString() })
    expect(deleted.body).toBe(true)
  })

  it('answers false for a malformed or unknown account id', async () => {
    const { cookie } = await loginAs(ctx.mongoose, { access: 'ADMIN' })
    for (const userid of ['not-an-id', '0123456789abcdef01234567']) {
      const res = await request(ctx.app).delete('/auth/user/delete').set('Cookie', cookie).query({ userid })
      expect(res.status).toBe(200)
      expect(res.body).toBe(false)
    }
  })
})

describe('admin user', () => {
  it('can change another user, but only allowed fields', async () => {
    const { user } = await loginAs(ctx.mongoose)
    const { cookie } = await loginAs(ctx.mongoose, { access: 'ADMIN' })
    const res = await request(ctx.app).put('/frontend/users').set('Cookie', cookie).send({
      _id: user._id.toString(),
      username: 'Renamed',
      discriminator: user.discriminator,
      access: 'BANNED',
      id: 'spoofed-discord-id',
      $where: 'sleep(1000)',
    })
    expect(res.body).toBe(true)
    const stored = await ctx.mongoose.connection.db.collection('ebgsusers').findOne({ _id: user._id })
    expect(stored).toMatchObject({ username: 'Renamed', access: 'BANNED', id: user.id })
  })

  it('rejects updates with an invalid id or shape', async () => {
    const { cookie } = await loginAs(ctx.mongoose, { access: 'ADMIN' })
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
    const { cookie } = await loginAs(ctx.mongoose, { access: 'ADMIN' })
    const res = await request(ctx.app).get('/frontend/users').set('Cookie', cookie)
    expect(res.status).toBe(200)
    expect(res.body.docs.length).toBeGreaterThan(0)
    // The admin page reads docs and total; keep the mongoose-paginate shape.
    expect(Object.keys(res.body).sort()).toEqual(['docs', 'limit', 'page', 'pages', 'total'])
    expect(res.body).toMatchObject({ limit: 10, page: 1, total: expect.any(Number), pages: expect.any(Number) })
  })

  it("can delete another account, which ends that user's sessions", async () => {
    const { cookie: theirs, user } = await loginAs(ctx.mongoose)
    const { cookie } = await loginAs(ctx.mongoose, { access: 'ADMIN' })
    const res = await request(ctx.app)
      .delete('/auth/user/delete')
      .set('Cookie', cookie)
      .query({ userid: user._id.toString() })
    expect(res.body).toBe(true)
    expect(res.headers['set-cookie']).toBeUndefined()
    expect((await request(ctx.app).get('/auth/check').set('Cookie', theirs)).body).toBe(false)
    expect((await request(ctx.app).get('/auth/check').set('Cookie', cookie)).body).toBe(true)
  })

  it('rejects a malformed user list query', async () => {
    const { cookie } = await loginAs(ctx.mongoose, { access: 'ADMIN' })
    for (const query of ['id=nope', 'beginsWith=a&beginsWith=b', 'page=0', 'page=x']) {
      const res = await request(ctx.app).get(`/frontend/users?${query}`).set('Cookie', cookie)
      expect(res.status, query).toBe(400)
    }
    const found = await request(ctx.app).get('/frontend/users?beginsWith=test&page=1').set('Cookie', cookie)
    expect(found.status).toBe(200)
  })
})

describe('rate limiting', () => {
  it('limits account routes per client IP, separately from the public API', async () => {
    const first = await request(ctx.app).get('/auth/check').set('X-Forwarded-For', '203.0.113.7')
    const second = await request(ctx.app).get('/auth/check').set('X-Forwarded-For', '203.0.113.7')
    const other = await request(ctx.app).get('/auth/check').set('X-Forwarded-For', '203.0.113.8')
    const remaining = (res) => Number(/r=(\d+)/.exec(res.headers.ratelimit)[1])
    expect(remaining(second)).toBe(remaining(first) - 1)
    expect(remaining(other)).toBe(remaining(first))

    // The public API has its own quota, so account traffic does not use it up
    const api = await request(ctx.app).get('/api/ebgs/v6/ticks').set('X-Forwarded-For', '203.0.113.7')
    expect(api.headers['ratelimit-policy']).toMatch(/^"api"; q=\d+; w=60/)
    expect(remaining(api)).toBe(Number(/q=(\d+)/.exec(api.headers['ratelimit-policy'])[1]) - 1)
  })
})
