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

// The outfitting and shipyard endpoints (/api/ebgs/v6/outfitting... and /shipyards...). The
// fixtures have none, so the tests give five fixture stations reports with known modules,
// ships and snapshots, and check the answers against the spec as well as by value.

import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { json } from '@elitebgs/db'

import { moduleDisplayName } from '../src/api/module_names.ts'
import { checkResponse } from '../src/modules/openapi/index.ts'
import { type FixtureRow, type TestContext, startApp, stopApp } from './helpers/app.ts'

let ctx: TestContext
const DAY = 24 * 60 * 60 * 1000

const FSD = 'int_hyperdrive_size5_class5'
const LASER = 'hpt_pulselaser_gimbal_medium'
const ARMOUR = 'sidewinder_armour_grade1'

interface Report {
  station: string
  ageDays: number
  security: string
  government: string
  states: string[]
  modules: string[]
  ships: string[]
}

// Station names from the fixtures. Duncan's Den and Clebsch Oasis were built by colonisation.
const REPORTS: Report[] = [
  { station: 'Jaques Station', ageDays: 1, security: '$system_security_high;', government: '$government_democracy;', states: [], modules: [FSD, LASER, ARMOUR], ships: ['python', 'sidewinder'] },
  { station: "Duncan's Den", ageDays: 2, security: '$system_security_medium;', government: '$government_democracy;', states: ['boom'], modules: [FSD], ships: ['python'] },
  { station: 'Clebsch Oasis', ageDays: 0.5, security: '$galaxy_map_security_low_criminal;', government: '$government_anarchy;', states: ['boom', 'expansion'], modules: [LASER], ships: ['sidewinder'] },
  { station: 'Hammel Terminal', ageDays: 3, security: '$system_security_high;', government: '$government_corporate;', states: [], modules: [ARMOUR], ships: [] },
  // Older than the default maxAge of 7 days
  { station: 'Ray Gateway', ageDays: 10, security: '$system_security_high;', government: '$government_corporate;', states: [], modules: [FSD, LASER], ships: ['python'] },
] // prettier-ignore

function station(name: string): FixtureRow {
  const found = ctx.fixtures.stations.find((s) => s.name === name)
  if (!found) throw new Error(`No fixture station ${name}`)
  return found
}

function system(stationName: string): FixtureRow {
  const found = ctx.fixtures.systems.find((s) => s._id === station(stationName).system_id)
  if (!found) throw new Error(`No fixture system for ${stationName}`)
  return found
}

beforeAll(async () => {
  ctx = await startApp()
  vi.useFakeTimers({ toFake: ['Date'], now: ctx.now })
  const symbols = [...new Set(REPORTS.flatMap((r) => [...r.modules, ...r.ships]))]
  const ids = new Map<string, number>()
  for (const table of ['modules', 'ships'] as const) {
    const rows = await ctx.db.selectFrom(table).select(['id', 'symbol']).where('symbol', 'in', symbols).execute()
    for (const row of rows) ids.set(row.symbol, row.id)
  }
  const idOf = (symbol: string): number => {
    const id = ids.get(symbol)
    if (id === undefined) throw new Error(`No module or ship ${symbol} in the seed`)
    return id
  }
  for (const r of REPORTS) {
    const s = station(r.station)
    const snapshot = {
      market_id: s.market_id,
      updated_at: new Date(ctx.now.getTime() - r.ageDays * DAY),
      controlling_minor_faction_id: s.controlling_minor_faction_id,
      owner_active_states: json(r.states.map((state) => ({ state }))),
      owner_pending_states: json([]),
      system_security: r.security,
      system_government: r.government,
      system_population: 1e8,
    }
    await ctx.db
      .insertInto('outfitting')
      .values({ ...snapshot, module_ids: r.modules.map(idOf) })
      .execute()
    if (r.ships.length > 0) {
      await ctx.db
        .insertInto('shipyards')
        .values({ ...snapshot, ship_ids: r.ships.map(idOf) })
        .execute()
    }
  }
})

afterAll(async () => {
  vi.useRealTimers()
  await stopApp()
})

async function get(path: string, operationId: string, status = 200) {
  const res = await request(ctx.app).get(`/api/ebgs/v6${path}`)
  expect(res.status, JSON.stringify(res.body)).toBe(status)
  expect(checkResponse(operationId, res.status, res.body)).toBeNull()
  return res.body as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any -- checked against the spec above
}

function names(body: { docs: { station: { name: string } }[] }): string[] {
  return body.docs.map((d) => d.station.name)
}

describe('moduleDisplayName', () => {
  const base = { symbol: 'x', name: null, mount: null, guidance: null, ship: null, size: null, rating: null }
  it('writes names as outfitting shows them', () => {
    expect(moduleDisplayName({ ...base, name: 'Frame Shift Drive', size: 5, rating: 'A' })).toBe('5A Frame Shift Drive')
    expect(
      moduleDisplayName({ ...base, name: 'Missile Rack', size: 2, rating: 'B', mount: 'Fixed', guidance: 'Dumbfire' }),
    ).toBe('2B Missile Rack (Fixed, Dumbfire)')
    expect(
      moduleDisplayName({
        ...base,
        symbol: 'eagle_armour_grade3',
        name: 'Military Grade Composite',
        ship: 'Eagle',
        size: 1,
        rating: 'I',
      }),
    ).toBe('Eagle Military Grade Composite')
    expect(moduleDisplayName({ ...base, symbol: 'hpt_new_thing' })).toBe('hpt_new_thing')
  })
})

describe('GET /outfitting/modules and /shipyards/ships', () => {
  it('lists the modules with display names', async () => {
    const body = await get('/outfitting/modules', 'listModules')
    expect(body).toContainEqual({
      symbol: LASER,
      name: '2F Pulse Laser (Gimballed)',
      group: 'Pulse Laser',
      category: 'hardpoint',
      mount: 'Gimballed',
      size: 2,
      rating: 'F',
    })
    expect(body.length).toBeGreaterThan(1000)
  })

  it('lists the ships', async () => {
    const body = await get('/shipyards/ships', 'listShips')
    expect(body).toContainEqual({ symbol: 'python', name: 'Python' })
  })
})

describe('GET /outfitting/stats and /shipyards/stats', () => {
  it('groups by security level, low to high', async () => {
    const body = await get(`/outfitting/stats?module=${FSD}&groupBy=security`, 'getOutfittingStats')
    expect(body).toMatchObject({ modules: [{ symbol: FSD, name: '5A Frame Shift Drive' }], maxAge: 7, stations: 4 })
    expect(body.groups).toEqual([
      { value: 'low', stations: 1, selling: 0 },
      { value: 'medium', stations: 1, selling: 1 },
      { value: 'high', stations: 2, selling: 1 },
    ])
  })

  it('counts only stations selling every module asked about', async () => {
    const body = await get(`/outfitting/stats?module=${FSD}&module=${LASER}`, 'getOutfittingStats')
    expect(body.groups).toEqual([{ value: 'all', stations: 4, selling: 1 }])
    const older = await get(`/outfitting/stats?module=${FSD}&module=${LASER}&maxAge=30`, 'getOutfittingStats')
    expect(older.groups).toEqual([{ value: 'all', stations: 5, selling: 2 }])
  })

  it('groups shipyards by origin and filters by state', async () => {
    const body = await get('/shipyards/stats?ship=python&groupBy=origin', 'getShipyardStats')
    expect(body.groups).toEqual([
      { value: 'colonised', stations: 2, selling: 1 },
      { value: 'original', stations: 1, selling: 1 },
    ])
    const boom = await get('/shipyards/stats?ship=sidewinder&state=boom', 'getShipyardStats')
    expect(boom.groups).toEqual([{ value: 'all', stations: 2, selling: 1 }])
  })

  it('refuses unknown symbols and a missing one', async () => {
    await get('/outfitting/stats?module=hpt_nothing', 'getOutfittingStats', 400)
    await get('/shipyards/stats?ship=python&ship=nothing', 'getShipyardStats', 400)
    await get('/outfitting/stats', 'getOutfittingStats', 400)
  })
})

describe('GET /outfitting and /shipyards', () => {
  it('lists the stations selling it, newest first, with their snapshot', async () => {
    const body = await get(`/outfitting?module=${LASER}`, 'listOutfitting')
    expect(body.total).toBe(2)
    expect(body.modules).toEqual([expect.objectContaining({ symbol: LASER })])
    expect(names(body as never)).toEqual(['Clebsch Oasis', 'Jaques Station'])
    expect(body.docs[0]).toMatchObject({
      market_id: station('Clebsch Oasis').market_id,
      owner_active_states: [{ state: 'boom' }, { state: 'expansion' }],
      security_level: 'low',
      government: '$government_anarchy;',
      population: 1e8,
      origin: 'colonised',
      system: { name: system('Clebsch Oasis').name },
    })
  })

  it('needs every ship asked about', async () => {
    const body = await get('/shipyards?ship=python&ship=sidewinder', 'listShipyards')
    expect(names(body as never)).toEqual(['Jaques Station'])
  })

  it('looks within a distance of a system, nearest first', async () => {
    const home = system('Jaques Station')
    const expected = REPORTS.filter((r) => r.ageDays <= 7 && r.modules.includes(ARMOUR))
      .map((r) => [r.station, Math.hypot(system(r.station).x - home.x, system(r.station).y - home.y, system(r.station).z - home.z)] as const)
      .filter(([, d]) => d <= 500)
      .sort((a, b) => a[1] - b[1])
      .map(([name]) => name) // prettier-ignore
    const body = await get(
      `/outfitting?module=${ARMOUR}&nearSystem=${encodeURIComponent(home.name)}&maxDistance=500`,
      'listOutfitting',
    )
    expect(names(body as never)).toEqual(expected)
    expect(body.docs[0].distance).toBe(0)
  })

  it('needs nearSystem for distances', async () => {
    await get(`/outfitting?module=${FSD}&sort=distance`, 'listOutfitting', 400)
    await get(`/shipyards?ship=python&maxDistance=20`, 'listShipyards', 400)
  })
})

describe('GET /outfitting/station and /shipyards/station', () => {
  it('lists what one station sells', async () => {
    const s = station('Jaques Station')
    const id = String(s._id)
    const body = await get(`/shipyards/station?id=${id}`, 'getStationShipyard')
    expect(body).toMatchObject({ station: { _id: s._id, name: 'Jaques Station' }, market_id: s.market_id })
    expect(body.ships.map((ship: { symbol: string }) => ship.symbol).sort()).toEqual(['python', 'sidewinder'])
    const outfitting = await get(`/outfitting/station?id=${id}`, 'getStationOutfitting')
    expect(outfitting.modules).toHaveLength(3)
  })

  it('answers 404 for a station with no report, and for an unknown id', async () => {
    await get(`/shipyards/station?id=${String(station('Hammel Terminal')._id)}`, 'getStationShipyard', 404)
    await get('/outfitting/station?id=000000000000000000000000', 'getStationOutfitting', 404)
    await get('/outfitting/station?id=nonsense', 'getStationOutfitting', 400)
  })
})
