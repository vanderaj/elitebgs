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

// Installation owners reported by logged-in commanders, the record administrators revert them
// from, and the public health summary.

import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import type { FactionId, InstallationId } from '@elitebgs/db'

import { checkResponse } from '../src/modules/openapi/index.ts'
import { type FixtureRow, type TestContext, loginAs, startApp, stopApp } from './helpers/app.ts'

let ctx: TestContext
let installation: FixtureRow
/** two factions present in the installation's system, neither its owner */
let factions: [FactionId, FactionId]
let absent: FactionId

beforeAll(async () => {
  ctx = await startApp()
  vi.useFakeTimers({ toFake: ['Date'], now: ctx.now })
  const presentIn = (systemId: string) =>
    ctx.fixtures.faction_presence.filter((p) => p.system_id === systemId).map((p) => p.faction_id as FactionId)
  // An installation the API lists, in a system with at least two factions besides its owner
  const found = ctx.fixtures.installations.find((i) => {
    const others = presentIn(i.system_id).filter((f) => f !== i.controlling_minor_faction_id)
    const isStation = ctx.fixtures.stations.some((s) => s.system_id === i.system_id && s.name_lower === i.name_lower)
    return others.length >= 2 && !isStation
  })
  if (!found) throw new Error('The fixtures have no installation in a system with three factions')
  installation = found
  const others = presentIn(found.system_id).filter((f) => f !== found.controlling_minor_faction_id)
  const [first, second] = others
  if (!first || !second) throw new Error('Two factions were found above')
  factions = [first, second]
  const elsewhere = ctx.fixtures.factions.find((f) => !presentIn(found.system_id).includes(f._id as FactionId))
  if (!elsewhere) throw new Error('Every fixture faction is in that system')
  absent = elsewhere._id as FactionId
})

afterAll(async () => {
  vi.useRealTimers()
  await stopApp()
})

const ownerPath = () => `/frontend/installations/${String(installation._id)}/owner`

async function publicInstallation() {
  const res = await request(ctx.app).get('/api/ebgs/v6/installations').query({ id: installation._id })
  expect(checkResponse('listInstallations', res.status, res.body)).toBeNull()
  return res.body.docs[0] as Record<string, unknown>
}

async function stored() {
  return ctx.db
    .selectFrom('installations')
    .selectAll()
    .where('_id', '=', installation._id as InstallationId)
    .executeTakeFirstOrThrow()
}

describe('a commander setting an installation’s owner', () => {
  it('sets it to a faction in the system, and the API says a commander reported it, not who', async () => {
    const { cookie, user } = await loginAs(ctx.db, { username: 'OwnerSetter' })
    const res = await request(ctx.app).put(ownerPath()).set('Cookie', cookie).send({ factionId: factions[0] })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ result: 'changed' })
    const doc = await publicInstallation()
    expect(doc.controlling_minor_faction_id).toBe(factions[0])
    expect(doc.controlling_minor_faction_source).toBe('commander')
    expect(JSON.stringify(doc)).not.toContain('OwnerSetter')
    expect(JSON.stringify(doc)).not.toContain(user._id)
    // The same owner again changes nothing
    const again = await request(ctx.app).put(ownerPath()).set('Cookie', cookie).send({ factionId: factions[0] })
    expect(again.body).toEqual({ result: 'unchanged' })
  })

  it('refuses a faction not in the system, an unknown installation and malformed ids', async () => {
    const { cookie } = await loginAs(ctx.db)
    const put = (path: string, body: unknown) =>
      request(ctx.app)
        .put(path)
        .set('Cookie', cookie)
        .send(body as object)
    expect((await put(ownerPath(), { factionId: absent })).status).toBe(400)
    expect((await put(`/frontend/installations/${'0'.repeat(24)}/owner`, { factionId: factions[0] })).status).toBe(404)
    expect((await put('/frontend/installations/nope/owner', { factionId: factions[0] })).status).toBe(400)
    expect((await put(ownerPath(), { factionId: 'nope' })).status).toBe(400)
    expect((await put(ownerPath(), { factionId: [factions[0]] })).status).toBe(400)
    expect((await stored()).controlling_minor_faction_id).toBe(factions[0])
  })

  it('refuses a cross-site request', async () => {
    const { cookie } = await loginAs(ctx.db)
    const res = await request(ctx.app)
      .put(ownerPath())
      .set('Cookie', cookie)
      .set('Sec-Fetch-Site', 'cross-site')
      .send({ factionId: factions[1] })
    expect(res.status).toBe(403)
    expect((await stored()).controlling_minor_faction_id).toBe(factions[0])
  })
})

describe('administrators checking commanders’ changes', () => {
  it('lists each change, newest first, with who made it and what it replaced', async () => {
    const { cookie: setter } = await loginAs(ctx.db, { username: 'SecondSetter' })
    await request(ctx.app).put(ownerPath()).set('Cookie', setter).send({ factionId: factions[1] })
    const { cookie } = await loginAs(ctx.db, { access: 'ADMIN' })
    const res = await request(ctx.app).get('/frontend/installation-owner-changes').set('Cookie', cookie)
    expect(res.status).toBe(200)
    expect(res.headers['cache-control']).toBe('no-store')
    const [newest, older] = res.body.docs as Record<string, unknown>[]
    expect(res.body.total).toBe(2)
    expect(newest).toMatchObject({
      installation: installation.name,
      faction_id: factions[1],
      previous_faction_id: factions[0],
      previous_source: 'commander',
      username: 'SecondSetter',
      current: true,
      reverted_at: null,
    })
    expect(older).toMatchObject({ username: 'OwnerSetter', faction_id: factions[0], current: false })
    expect(
      (await request(ctx.app).get('/frontend/installation-owner-changes?limit=7').set('Cookie', cookie)).status,
    ).toBe(400)
  })

  it('reverts the current change, putting back exactly what it replaced, once', async () => {
    const { cookie } = await loginAs(ctx.db, { access: 'ADMIN', username: 'Reverter' })
    const list = async () =>
      (await request(ctx.app).get('/frontend/installation-owner-changes').set('Cookie', cookie)).body.docs as {
        _id: string
        current: boolean
        reverted_by_username: string | null
      }[]
    const [newest, older] = await list()
    if (!newest || !older) throw new Error('Run the whole file: the changes come from the tests above')
    const before = await stored()
    const revert = (id: string) =>
      request(ctx.app).post(`/frontend/installation-owner-changes/${id}/revert`).set('Cookie', cookie).send({})
    // The older change has been replaced by the newer one: it can't be reverted
    expect((await revert(older._id)).status).toBe(409)
    expect((await revert(newest._id)).body).toEqual({ result: 'reverted' })
    const after = await stored()
    expect(after.controlling_minor_faction_id).toBe(factions[0])
    expect(after.controlling_minor_faction_source).toBe('commander')
    expect(after.controlling_minor_faction_updated_at?.getTime()).toBeLessThanOrEqual(
      before.controlling_minor_faction_updated_at?.getTime() ?? 0,
    )
    expect((await revert(newest._id)).status).toBe(409)
    expect((await revert('0'.repeat(24))).status).toBe(404)
    expect((await revert('nope')).status).toBe(400)
    const [reverted, nowCurrent] = await list()
    expect(reverted?.reverted_by_username).toBe('Reverter')
    // With the newer change undone, the older one is the installation's owner again
    expect(nowCurrent?.current).toBe(true)
    // Reverting that one too puts back what the fixtures had
    await revert(nowCurrent?._id ?? '')
    const original = await stored()
    expect(original.controlling_minor_faction_id).toBe(installation.controlling_minor_faction_id)
    expect(original.controlling_minor_faction_source).toBe(installation.controlling_minor_faction_source)
  })
})

describe('GET /api/ebgs/v6/health', () => {
  it('says whether each service is up, without the admin page’s details', async () => {
    const res = await request(ctx.app).get('/api/ebgs/v6/health')
    expect(res.status).toBe(200)
    expect(checkResponse('getHealth', res.status, res.body)).toBeNull()
    expect(res.headers['access-control-allow-origin']).toBe('*')
    expect(res.body.services[0]).toEqual({ name: 'Backend', status: 'up' })
    for (const secret of ['version', 'signedInSessions', 'queue', 'rejections', 'uptime', 'redis']) {
      expect(JSON.stringify(res.body)).not.toContain(secret)
    }
  })
})
