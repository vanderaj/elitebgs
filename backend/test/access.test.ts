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

// Who may use each account and admin route. The routes are read from the routers themselves,
// so a new route fails this test until it is listed here with who may use it: an account's
// profile and squadron choices are its own, and the admin area is for administrators only.

import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { type TestContext, loginAs, startApp, stopApp } from './helpers/app.ts'

let ctx: TestContext
// The routers, imported once the app has started: their config must see the test environment
let routers: { stack: Layer[] }[] = []

beforeAll(async () => {
  ctx = await startApp()
  const [{ router: authUser }, { router: frontEnd }] = await Promise.all([
    import('../src/routes/auth/auth_user.ts'),
    import('../src/routes/front_end.ts'),
  ])
  routers = [authUser, frontEnd] as unknown as { stack: Layer[] }[]
  vi.useFakeTimers({ toFake: ['Date'], now: ctx.now })
})

afterAll(async () => {
  vi.useRealTimers()
  await stopApp()
})

type Method = 'get' | 'post' | 'put' | 'delete'
/** account: any logged-in user, for their own account; admin: administrators only */
type Who = 'account' | 'admin'

const ID = '0123456789abcdef01234567'

// Every route of the two routers, with who may use it and a request to try it with
const ROUTES: Record<string, { who: Who; path: string }> = {
  'put /monitor/factions/hidden': { who: 'account', path: '/auth/user/monitor/factions/hidden' },
  'put /power': { who: 'account', path: '/auth/user/power' },
  'put /squadron': { who: 'account', path: '/auth/user/squadron' },
  'post /monitor/factions': { who: 'account', path: '/auth/user/monitor/factions' },
  'post /monitor/systems': { who: 'account', path: '/auth/user/monitor/systems' },
  'delete /monitor/factions': { who: 'account', path: '/auth/user/monitor/factions' },
  'delete /monitor/systems': { who: 'account', path: '/auth/user/monitor/systems' },
  'delete /delete': { who: 'account', path: `/auth/user/delete?userid=${ID}` },
  'put /installations/:id/owner': { who: 'account', path: `/frontend/installations/${ID}/owner` },
  'get /installation-owner-changes': { who: 'admin', path: '/frontend/installation-owner-changes' },
  'post /installation-owner-changes/:id/revert': {
    who: 'admin',
    path: `/frontend/installation-owner-changes/${ID}/revert`,
  },
  'get /users': { who: 'admin', path: '/frontend/users' },
  'get /health': { who: 'admin', path: '/frontend/health' },
  'put /users': { who: 'admin', path: '/frontend/users' },
}

interface Layer {
  route?: { path: string; methods: Record<string, boolean> }
}

/** The routes a router serves, as "method path". */
function routesOf(router: { stack: Layer[] }): string[] {
  return router.stack.flatMap((layer) =>
    layer.route ? Object.keys(layer.route.methods).map((method) => `${method} ${layer.route?.path ?? ''}`) : [],
  )
}

function send(method: Method, path: string, cookie?: string) {
  const req = request(ctx.app)[method](path)
  if (cookie) void req.set('Cookie', cookie)
  return method === 'get' || method === 'delete' ? req : req.send({})
}

describe('account and admin routes', () => {
  it('lists who may use every route', () => {
    const [authUser, frontEnd] = routers
    const served = [
      // GET /auth/user answers everyone, with the caller's own profile or nothing (below)
      ...(authUser ? routesOf(authUser) : []).filter((r) => r !== 'get /'),
      ...(frontEnd ? routesOf(frontEnd) : []),
    ]
    expect(served.sort()).toEqual(Object.keys(ROUTES).sort())
  })

  it('refuse anonymous callers, with no data', async () => {
    for (const [route, { path }] of Object.entries(ROUTES)) {
      const method = route.split(' ')[0] as Method
      const res = await send(method, path)
      // delete /delete answers 403 rather than 401, as it always has
      expect([401, 403], `${route} anonymous`).toContain(res.status)
      expect(JSON.stringify(res.body ?? '').length, `${route} sends nothing`).toBeLessThan(60)
    }
  })

  it('refuse admin routes to logged-in users who are not administrators', async () => {
    const { cookie } = await loginAs(ctx.db)
    for (const [route, { who, path }] of Object.entries(ROUTES)) {
      if (who !== 'admin') continue
      const method = route.split(' ')[0] as Method
      const res = await send(method, path, cookie)
      expect(res.status, `${route} as a user`).toBe(403)
    }
  })

  it('let administrators use the admin routes', async () => {
    const { cookie } = await loginAs(ctx.db, { access: 'ADMIN' })
    for (const [route, { who, path }] of Object.entries(ROUTES)) {
      if (who !== 'admin') continue
      const method = route.split(' ')[0] as Method
      const res = await send(method, path, cookie)
      expect([401, 403], `${route} as an administrator`).not.toContain(res.status)
    }
  })

  it('refuse a banned account every change but deleting itself', async () => {
    const { cookie } = await loginAs(ctx.db, { access: 'BANNED' })
    for (const [route, { who, path }] of Object.entries(ROUTES)) {
      if (route === 'delete /delete') continue
      const method = route.split(' ')[0] as Method
      const res = await send(method, path, cookie)
      expect(res.status, `${route} banned (${who})`).toBe(403)
    }
  })
})

describe('the profile', () => {
  it('is only the caller’s own, and empty for anonymous callers', async () => {
    expect((await request(ctx.app).get('/auth/user')).body).toEqual({})
    const mine = await loginAs(ctx.db, { username: 'Mine' })
    const theirs = await loginAs(ctx.db, { username: 'Theirs' })
    const res = await request(ctx.app).get('/auth/user').set('Cookie', mine.cookie)
    expect(res.body._id).toBe(mine.user._id)
    expect(JSON.stringify(res.body)).not.toContain(theirs.user._id)
  })

  it('cannot delete another account', async () => {
    const mine = await loginAs(ctx.db)
    const theirs = await loginAs(ctx.db)
    const res = await request(ctx.app)
      .delete('/auth/user/delete')
      .set('Cookie', mine.cookie)
      .query({ userid: theirs.user._id })
    expect(res.status).toBe(403)
    expect(
      await ctx.db.selectFrom('users').select('_id').where('_id', '=', theirs.user._id).executeTakeFirst(),
    ).toBeDefined()
  })
})

describe('the public API and charts', () => {
  it('carry no account data', async () => {
    const { user } = await loginAs(ctx.db, { username: 'PrivateCmdrName' })
    for (const path of [
      '/api/ebgs/v6/openapi.json',
      '/api/ebgs/v6/health',
      `/api/ebgs/v6/installations?systemId=${ID}`,
    ]) {
      const res = await request(ctx.app).get(path)
      expect(JSON.stringify(res.body), path).not.toContain('PrivateCmdrName')
      expect(JSON.stringify(res.body), path).not.toContain(user._id)
    }
  })
})
