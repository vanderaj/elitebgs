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

// Characterization tests: pin what the public v5 API returns today, so upgrades
// and refactors can prove they changed nothing. Inputs are picked from the
// committed fixtures; if a snapshot changes, the behaviour changed.

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import request from 'supertest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { startApp, stopApp } = require('./helpers/app')

let ctx
let pick

beforeAll(async () => {
  ctx = await startApp()
  vi.useFakeTimers({ toFake: ['Date'], now: ctx.now })
  const byName = (a, b) => a.name_lower.localeCompare(b.name_lower)
  const factions = [...ctx.fixtures.ebgsfactionv5].sort(byName)
  const systems = [...ctx.fixtures.ebgssystemv5].sort(byName)
  const stations = [...ctx.fixtures.ebgsstationv5].sort(byName)
  const presence = factions.flatMap((f) => f.faction_presence.map((p) => ({ faction: f, p })))
  const withActive = presence.find(({ p }) => p.active_states?.length)
  const withPending = presence.find(({ p }) => p.pending_states?.length)
  const withRecovering = presence.find(({ p }) => p.recovering_states?.length)
  const ticks = ctx.fixtures.ticktimesv4.map((t) => t.time.$date).sort()
  pick = {
    faction: factions[0],
    multiSystemFaction: [...factions].sort((a, b) => b.faction_presence.length - a.faction_presence.length)[0],
    system: systems[0],
    systemWithConflict: systems.find((s) => s.conflicts?.length) ?? systems[0],
    station: stations[0] ?? { name: 'none', _id: { $oid: '000000000000000000000000' } },
    activeState: withActive?.p.active_states[0].state ?? 'none',
    pendingState: withPending?.p.pending_states[0].state ?? 'none',
    recoveringState: withRecovering?.p.recovering_states[0].state ?? 'none',
    timeMin: Date.parse(ticks[0]),
    timeMax: ctx.now.getTime()
  }
})

afterAll(async () => {
  vi.useRealTimers()
  await stopApp(ctx.mongoose)
})

async function get(url, query) {
  const res = await request(ctx.app).get(url).query(query)
  return { status: res.status, body: res.body }
}

describe('GET /api/ebgs/v5/factions', () => {
  const url = '/api/ebgs/v5/factions'
  const cases = {
    'no parameters': () => ({}),
    'page 2': () => ({ page: 2 }),
    'by name': () => ({ name: pick.faction.name }),
    'by name, different case': () => ({ name: pick.faction.name.toUpperCase() }),
    'by id': () => ({ id: pick.faction._id.$oid }),
    beginsWith: () => ({ beginsWith: pick.faction.name.slice(0, 3) }),
    'by allegiance': () => ({ allegiance: pick.faction.allegiance }),
    'by government': () => ({ government: pick.faction.government }),
    'by system': () => ({ system: pick.multiSystemFaction.faction_presence[0].system_name }),
    'by systemId': () => ({ systemId: pick.multiSystemFaction.faction_presence[0].system_id.$oid }),
    'by activeState': () => ({ activeState: pick.activeState }),
    'by pendingState': () => ({ pendingState: pick.pendingState }),
    'by recoveringState': () => ({ recoveringState: pick.recoveringState }),
    'influence range': () => ({ influenceGT: 0.1, influenceLT: 0.5 }),
    minimal: () => ({ name: pick.faction.name, minimal: true }),
    count: () => ({ count: 2 }),
    'history window': () => ({ name: pick.multiSystemFaction.name, timeMin: pick.timeMin, timeMax: pick.timeMax }),
    'no match': () => ({ name: 'No Such Faction Anywhere' }),
    'invalid id': () => ({ id: 'not-an-object-id' }),
    'operator injection in name': () => ({ 'name[$ne]': 'x' })
  }
  for (const [label, query] of Object.entries(cases)) {
    it(label, async () => {
      expect(await get(url, query())).toMatchSnapshot()
    })
  }
  it('selects several values with a repeated key', async () => {
    const names = [pick.faction.name, pick.multiSystemFaction.name]
    const qs = new URLSearchParams([['minimal', 'true'], ...names.map((n) => ['name', n])])
    const res = await request(ctx.app).get(`${url}?${qs}`)
    expect(res.status).toBe(200)
    expect(res.body.docs.map((d) => d.name).sort()).toEqual([...new Set(names)].sort())
  })
})

describe('GET /api/ebgs/v5/systems', () => {
  const url = '/api/ebgs/v5/systems'
  const cases = {
    'no parameters': () => ({}),
    'by name': () => ({ name: pick.system.name }),
    'by name, different case': () => ({ name: pick.system.name.toLowerCase() }),
    'by id': () => ({ id: pick.system._id.$oid }),
    beginsWith: () => ({ beginsWith: pick.system.name.slice(0, 2) }),
    'by allegiance': () => ({ allegiance: pick.system.allegiance }),
    'by government': () => ({ government: pick.system.government }),
    'by state': () => ({ state: pick.system.state }),
    'by primaryEconomy': () => ({ primaryEconomy: pick.system.primary_economy }),
    'by secondaryEconomy': () => ({ secondaryEconomy: pick.system.secondary_economy }),
    'by security': () => ({ security: pick.system.security }),
    'by faction': () => ({ faction: pick.system.controlling_minor_faction }),
    'by faction, controlling only': () => ({ faction: pick.system.controlling_minor_faction, factionControl: true }),
    'reference distance': () => ({ referenceDistance: 50, referenceDistanceMin: 0, name: pick.system.name }),
    'near a reference system': () => ({ referenceSystem: pick.system.name, referenceDistance: 30 }),
    'near a reference system id': () => ({ referenceSystemId: pick.system._id.$oid, referenceDistance: 30 }),
    'with conflict': () => ({ name: pick.systemWithConflict.name }),
    minimal: () => ({ name: pick.system.name, minimal: true }),
    count: () => ({ count: 2 }),
    'history window': () => ({ name: pick.system.name, timeMin: pick.timeMin, timeMax: pick.timeMax }),
    'no match': () => ({ name: 'No Such System' }),
    'invalid id': () => ({ id: 'nope' }),
    'operator injection in name': () => ({ 'name[$gt]': '' })
  }
  for (const [label, query] of Object.entries(cases)) {
    it(label, async () => {
      expect(await get(url, query())).toMatchSnapshot()
    })
  }
})

describe('GET /api/ebgs/v5/stations', () => {
  const url = '/api/ebgs/v5/stations'
  const cases = {
    'no parameters': () => ({}),
    'by name': () => ({ name: pick.station.name }),
    'by id': () => ({ id: pick.station._id.$oid }),
    beginsWith: () => ({ beginsWith: pick.station.name.slice(0, 2) }),
    'by system': () => ({ system: pick.station.system }),
    'by type': () => ({ type: pick.station.type }),
    'by economy': () => ({ economy: pick.station.economy }),
    'by allegiance': () => ({ allegiance: pick.station.allegiance }),
    'by government': () => ({ government: pick.station.government }),
    'by state': () => ({ state: pick.station.state }),
    'history window': () => ({ name: pick.station.name, timeMin: pick.timeMin, timeMax: pick.timeMax }),
    'no match': () => ({ name: 'No Such Station' }),
    'invalid id': () => ({ id: 'nope' })
  }
  for (const [label, query] of Object.entries(cases)) {
    it(label, async () => {
      expect(await get(url, query())).toMatchSnapshot()
    })
  }
})

describe('GET /api/ebgs/v5/ticks', () => {
  const url = '/api/ebgs/v5/ticks'
  it('latest tick', async () => {
    expect(await get(url, {})).toMatchSnapshot()
  })
  it('window', async () => {
    expect(await get(url, { timeMin: pick.timeMin, timeMax: pick.timeMax })).toMatchSnapshot()
  })
  it('timeMin only', async () => {
    expect(await get(url, { timeMin: pick.timeMin })).toMatchSnapshot()
  })
})

describe('GET /api/ingameids', () => {
  it('all', async () => {
    expect(await get('/api/ingameids/all', {})).toMatchSnapshot()
  })
  for (const entity of [
    'state',
    'superpower',
    'economy',
    'government',
    'security',
    'station',
    'happiness',
    'unknown'
  ]) {
    it(entity, async () => {
      expect(await get(`/api/ingameids/${entity}`, {})).toMatchSnapshot()
    })
  }
})

describe('API docs', () => {
  it('serves the Swagger document', async () => {
    const res = await request(ctx.app).get('/api/ebgs/v5/api-docs.json')
    expect(res.status).toBe(200)
    expect(JSON.parse(res.text)).toMatchSnapshot()
  })
})

describe('unknown routes', () => {
  it('returns 404', async () => {
    const res = await request(ctx.app).get('/api/ebgs/v5/nothing-here')
    expect(res.status).toBe(404)
  })
})
