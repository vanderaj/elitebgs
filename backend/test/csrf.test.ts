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

// Cross-site request forgery and CORS on the cookie-authenticated routes, and CORS on the public API

import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { isSameOriginRequest } from '../src/modules/security/csrf.ts'
import { sessionCookieFor } from '../src/modules/security/session_cookie.ts'
import { type TestContext, loginAs, startApp, stopApp } from './helpers/app.ts'

const SITE = 'https://bgs.example.test'
const EVIL = 'https://evil.example'

describe('isSameOriginRequest', () => {
  const trusted = new Set([SITE])
  const post = (headers: { origin?: string; secFetchSite?: string; host?: string | undefined }) =>
    isSameOriginRequest({ method: 'POST', host: 'bgs.example.test', ...headers }, trusted)

  it('lets any site send safe methods', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS', 'get']) {
      expect(isSameOriginRequest({ method, origin: EVIL, secFetchSite: 'cross-site' }, trusted)).toBe(true)
    }
  })

  it('accepts the site itself by Fetch Metadata or its trusted origin', () => {
    expect(post({ secFetchSite: 'same-origin', origin: SITE })).toBe(true)
    expect(post({ secFetchSite: 'none' })).toBe(true)
    // A trusted origin passes even through a proxy that changed what the browser reported
    expect(post({ origin: SITE, secFetchSite: 'cross-site' })).toBe(true)
  })

  it('refuses other sites, sibling subdomains included', () => {
    expect(post({ secFetchSite: 'cross-site', origin: EVIL })).toBe(false)
    expect(post({ secFetchSite: 'same-site', origin: 'https://other.example.test' })).toBe(false)
  })

  it('falls back to Origin against Host in browsers without Fetch Metadata', () => {
    expect(post({ origin: 'https://bgs.example.test', host: 'bgs.example.test' })).toBe(true)
    expect(post({ origin: 'http://localhost:3010', host: 'localhost:3010' })).toBe(true)
    expect(post({ origin: EVIL })).toBe(false)
    expect(post({ origin: 'null' })).toBe(false)
    expect(post({ origin: 'not a url' })).toBe(false)
    expect(post({ origin: 'http://localhost:3010', host: undefined })).toBe(false)
  })

  it('accepts clients that are not browsers (no Origin and no Fetch Metadata)', () => {
    expect(post({})).toBe(true)
  })
})

describe('sessionCookieFor', () => {
  it('prefixes the cookie on https, by whether the site has the domain to itself', () => {
    expect(sessionCookieFor('https://bgs.example.org')).toEqual({ name: '__Host-EliteBGS', secure: true })
    expect(sessionCookieFor('https://example.org/elitebgs')).toEqual({ name: '__Secure-EliteBGS', secure: true })
    expect(sessionCookieFor('http://localhost:3010')).toEqual({ name: 'EliteBGS', secure: false })
  })
})

describe('the running app', () => {
  let ctx: TestContext

  beforeAll(async () => {
    ctx = await startApp()
  })
  afterAll(async () => {
    await stopApp()
  })

  async function monitoredCount(cookie: string) {
    const me = await request(ctx.app).get('/auth/user').set('Cookie', cookie)
    return (me.body as { factions: unknown[] }).factions.length
  }

  async function monitorFrom(cookie: string, headers: Record<string, string>) {
    const faction = await ctx.db.selectFrom('factions').select('_id').limit(1).executeTakeFirstOrThrow()
    return request(ctx.app)
      .post('/auth/user/monitor/factions')
      .set('Cookie', cookie)
      .set(headers)
      .send({ factions: faction._id })
  }

  it('refuses account changes from other sites and sibling subdomains', async () => {
    const { cookie } = await loginAs(ctx.db)
    for (const headers of [
      { Origin: EVIL, 'Sec-Fetch-Site': 'cross-site' },
      { Origin: 'https://other.example.test', 'Sec-Fetch-Site': 'same-site' },
      { Origin: EVIL },
      { Origin: 'null' },
    ]) {
      const res = await monitorFrom(cookie, headers)
      expect(res.status).toBe(403)
      expect(res.body).toEqual({ message: 'Cross-site request refused', error: {} })
    }
    expect(await monitoredCount(cookie)).toBe(0)
  })

  it('accepts account changes from the site itself', async () => {
    const { cookie } = await loginAs(ctx.db)
    const res = await monitorFrom(cookie, { Origin: SITE, 'Sec-Fetch-Site': 'same-origin' })
    expect(res.body).toBe(true)
    expect(await monitoredCount(cookie)).toBe(1)
  })

  it('refuses a cross-site logout and an admin change', async () => {
    const { cookie } = await loginAs(ctx.db, { access: 'ADMIN' })
    const cross = { Origin: EVIL, 'Sec-Fetch-Site': 'cross-site' }
    expect((await request(ctx.app).post('/auth/logout').set('Cookie', cookie).set(cross)).status).toBe(403)
    const update = await request(ctx.app)
      .put('/frontend/users')
      .set('Cookie', cookie)
      .set(cross)
      .send({ _id: '0123456789abcdef01234567', access: 'BANNED' })
    expect(update.status).toBe(403)
    expect((await request(ctx.app).get('/auth/check').set('Cookie', cookie)).body).toBe(true)
  })

  it('refuses bodies other than JSON, and accepts an empty one', async () => {
    const { cookie } = await loginAs(ctx.db)
    for (const type of ['form', 'text', 'multipart/form-data; boundary=x']) {
      const res = await request(ctx.app)
        .post('/auth/user/monitor/factions')
        .set('Cookie', cookie)
        .set(
          'Content-Type',
          type === 'form' ? 'application/x-www-form-urlencoded' : type === 'text' ? 'text/plain' : type,
        )
        .send('factions=0123456789abcdef01234567')
      expect(res.status).toBe(415)
    }
    const out = await request(ctx.app).post('/auth/logout').set('Cookie', cookie).set('Content-Length', '0')
    expect(out.body).toBe(true)
  })

  it('sends no CORS headers from the account routes, so other sites cannot read them', async () => {
    const { cookie } = await loginAs(ctx.db)
    const preflight = await request(ctx.app)
      .options('/auth/user/monitor/factions')
      .set('Origin', EVIL)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type')
    expect(preflight.headers['access-control-allow-origin']).toBeUndefined()
    const read = await request(ctx.app).get('/auth/user').set('Cookie', cookie).set('Origin', EVIL)
    expect(read.headers['access-control-allow-origin']).toBeUndefined()
    expect(read.headers['access-control-allow-credentials']).toBeUndefined()
  })

  it('lets any site read the public API, without credentials', async () => {
    const res = await request(ctx.app).get('/api/ebgs/v6/ticks').set('Origin', EVIL)
    expect(res.status).toBe(200)
    expect(res.headers['access-control-allow-origin']).toBe('*')
    expect(res.headers['access-control-allow-credentials']).toBeUndefined()
    expect(res.headers['access-control-expose-headers']).toContain('API-Version')
  })
})
