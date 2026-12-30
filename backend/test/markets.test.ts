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

// The market endpoints (/api/ebgs/v6/markets, /markets/stats, /markets/commodities). The
// fixtures have no markets, so the tests give six fixture stations one each, with known
// prices and snapshots, and check the answers against the spec as well as by value.

import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { json } from '@elitebgs/db'

import { checkResponse } from '../src/modules/openapi/index.ts'
import { type FixtureRow, type TestContext, startApp, stopApp } from './helpers/app.ts'

let ctx: TestContext
const DAY = 24 * 60 * 60 * 1000

interface Market {
  station: string
  ageDays: number
  security: string
  government: string
  population: number
  states: string[]
  agronomic?: { sell: number; demand: number }
  grain?: { buy: number; stock: number }
  /** with a black market, and the commodities its market reported as illegal (undefined: not reported) */
  blackMarket?: { prohibited?: string[] }
}

// Station names from the fixtures. Duncan's Den and Clebsch Oasis were built by colonisation.
const MARKETS: Market[] = [
  { station: 'Jaques Station', ageDays: 1, security: '$system_security_high;', government: '$government_democracy;', population: 1e9, states: [], agronomic: { sell: 3500, demand: 1000 }, blackMarket: {} },
  { station: "Duncan's Den", ageDays: 2, security: '$system_security_medium;', government: '$government_democracy;', population: 5e7, states: ['boom'], agronomic: { sell: 7000, demand: 20000 } },
  { station: 'Clebsch Oasis', ageDays: 1, security: '$galaxy_map_security_low_criminal;', government: '$government_anarchy;', population: 2e6, states: ['boom', 'expansion'], agronomic: { sell: 8000, demand: 50000 }, grain: { buy: 200, stock: 900000 }, blackMarket: { prohibited: ['battleweapons', 'slaves'] } },
  // Demand of 1: listed, but not buying
  { station: 'Riess Hub', ageDays: 3, security: '$system_security_low;', government: '$government_corporate;', population: 3e8, states: ['expansion'], agronomic: { sell: 4200, demand: 1 }, blackMarket: { prohibited: ['slaves', 'grain'] } },
  { station: 'Hammel Terminal', ageDays: 1, security: '$system_security_high;', government: '$government_democracy;', population: 4e9, states: [], grain: { buy: 250, stock: 50000 } },
  // Older than the default maxAge of 7 days
  { station: 'Ray Gateway', ageDays: 10, security: '$system_security_high;', government: '$government_corporate;', population: 7e8, states: [], agronomic: { sell: 9999, demand: 500 }, blackMarket: { prohibited: ['slaves'] } },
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
  const ids = Object.fromEntries(
    (
      await ctx.db
        .selectFrom('commodities')
        .select(['id', 'symbol'])
        .where('symbol', 'in', ['agronomictreatment', 'grain'])
        .execute()
    ).map((row) => [row.symbol, row.id]),
  )
  const commodityId = (symbol: string): number => {
    const id = ids[symbol]
    if (id === undefined) throw new Error(`No commodity ${symbol} in the seed`)
    return id
  }
  for (const m of MARKETS) {
    const s = station(m.station)
    await ctx.db
      .insertInto('markets')
      .values({
        market_id: s.market_id,
        updated_at: new Date(ctx.now.getTime() - m.ageDays * DAY),
        controlling_minor_faction_id: s.controlling_minor_faction_id,
        owner_active_states: json(m.states.map((state) => ({ state }))),
        owner_pending_states: json([]),
        system_security: m.security,
        system_government: m.government,
        system_population: m.population,
        prohibited: m.blackMarket?.prohibited ?? null,
      })
      .execute()
    if (m.blackMarket) {
      await ctx.db
        .updateTable('stations')
        .set({ services: [...((s.services as string[] | null) ?? []), 'blackmarket'] })
        .where('market_id', '=', s.market_id)
        .execute()
    }
    const base = { market_id: s.market_id, mean_price: 3000, stock_bracket: 0, demand_bracket: 0, status_flags: null }
    if (m.agronomic) {
      await ctx.db
        .insertInto('market_commodities')
        .values({
          ...base,
          commodity_id: commodityId('agronomictreatment'),
          buy_price: 0,
          sell_price: m.agronomic.sell,
          stock: 0,
          demand: m.agronomic.demand,
          demand_bracket: 2,
        })
        .execute()
    }
    if (m.grain) {
      await ctx.db
        .insertInto('market_commodities')
        .values({
          ...base,
          commodity_id: commodityId('grain'),
          buy_price: m.grain.buy,
          sell_price: 180,
          stock: m.grain.stock,
          demand: 0,
          stock_bracket: 3,
          status_flags: ['producer'],
        })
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

/** A stats answer's groups as value → [markets, trading, median price]. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- as above
function summary(body: Record<string, any>): Record<string, [number, number, number | null]> {
  return Object.fromEntries(
    (body.groups as { value: string; markets: number; trading: number; price?: { median: number } }[]).map((g) => [
      g.value,
      [g.markets, g.trading, g.price?.median ?? null],
    ]),
  )
}

describe('GET /markets/commodities', () => {
  it('lists the commodities with their names and categories', async () => {
    const body = await get('/markets/commodities', 'listCommodities')
    expect(body).toContainEqual({
      symbol: 'agronomictreatment',
      name: 'Agronomic Treatment',
      category: 'Chemicals',
      rare: false,
    })
    expect(body.length).toBeGreaterThan(400)
  })
})

describe('GET /markets/stats', () => {
  it('groups by security level, low to high, counting Criminal systems with their level', async () => {
    const body = await get('/markets/stats?commodity=Agronomic%20Treatment&groupBy=security', 'getMarketStats')
    expect(body).toMatchObject({
      commodity: { symbol: 'agronomictreatment', name: 'Agronomic Treatment' },
      side: 'demand',
      groupBy: 'security',
      maxAge: 7,
      markets: 5,
    })
    expect(summary(body)).toEqual({ high: [2, 1, 3500], low: [2, 1, 8000], medium: [1, 1, 7000] })
    // Least policed first
    expect(body.groups.map((g: { value: string }) => g.value)).toEqual(['low', 'medium', 'high'])
    expect(body.groups.find((g: { value: string }) => g.value === 'low').quantity).toEqual({
      min: 50000, p25: 50000, median: 50000, p75: 50000, max: 50000,
    }) // prettier-ignore
  })

  it('puts a market in the group of each of its owner’s states', async () => {
    const body = await get('/markets/stats?commodity=agronomictreatment&groupBy=state', 'getMarketStats')
    expect(summary(body)).toEqual({ boom: [2, 2, 7500], expansion: [2, 1, 8000], none: [2, 1, 3500] })
  })

  it('filters by state, origin, security and government', async () => {
    expect((await get('/markets/stats?commodity=agronomictreatment&state=boom', 'getMarketStats')).markets).toBe(2)
    expect((await get('/markets/stats?commodity=agronomictreatment&state=none', 'getMarketStats')).markets).toBe(2)
    expect(
      summary(await get('/markets/stats?commodity=agronomictreatment&origin=colonised', 'getMarketStats')),
    ).toEqual({
      all: [2, 2, 7500],
    })
    const criminal = await get(
      '/markets/stats?commodity=agronomictreatment&security=low&government=$government_anarchy;',
      'getMarketStats',
    )
    expect(summary(criminal)).toEqual({ all: [1, 1, 8000] })
  })

  it('includes older markets with a longer maxAge', async () => {
    const body = await get('/markets/stats?commodity=agronomictreatment&groupBy=security&maxAge=30', 'getMarketStats')
    expect(body.markets).toBe(6)
    expect(summary(body).high).toEqual([3, 2, 6750])
  })

  it('reports supply at the price stations ask', async () => {
    const body = await get('/markets/stats?commodity=grain&side=supply&groupBy=origin', 'getMarketStats')
    expect(summary(body)).toEqual({ colonised: [2, 1, 200], original: [3, 1, 250] })
  })

  it('refuses an unknown commodity, and minStrength without exactly one economy', async () => {
    await get('/markets/stats?commodity=unobtainium', 'getMarketStats', 400)
    await get('/markets/stats?commodity=grain&minStrength=2', 'getMarketStats', 400)
  })

  it('filters on the strength of one economy', async () => {
    const economy = station('Clebsch Oasis').economy as string
    const body = await get(
      `/markets/stats?commodity=agronomictreatment&economy=${encodeURIComponent(economy)}&minStrength=0`,
      'getMarketStats',
    )
    expect(body.markets).toBeGreaterThan(0)
    const none = await get(
      `/markets/stats?commodity=agronomictreatment&economy=${encodeURIComponent(economy)}&minStrength=100`,
      'getMarketStats',
    )
    expect(none).toMatchObject({ markets: 0, groups: [] })
  })
})

describe('GET /markets', () => {
  it('lists the stations buying, highest price first, with their snapshot', async () => {
    const body = await get('/markets?commodity=agronomictreatment', 'listMarkets')
    expect(body.total).toBe(3)
    expect(body.docs.map((d: { station: { name: string }; price: number }) => [d.station.name, d.price])).toEqual([
      ['Clebsch Oasis', 8000],
      ["Duncan's Den", 7000],
      ['Jaques Station', 3500],
    ])
    expect(body.docs[0]).toMatchObject({
      market_id: station('Clebsch Oasis').market_id,
      quantity: 50000,
      bracket: 2,
      owner_active_states: [{ state: 'boom' }, { state: 'expansion' }],
      security_level: 'low',
      government: '$government_anarchy;',
      population: 2e6,
      origin: 'colonised',
      system: { name: system('Clebsch Oasis').name },
    })
  })

  it('lists the stations selling, lowest price first', async () => {
    const body = await get('/markets?commodity=grain&side=supply', 'listMarkets')
    expect(body.docs.map((d: { station: { name: string }; price: number }) => [d.station.name, d.price])).toEqual([
      ['Clebsch Oasis', 200],
      ['Hammel Terminal', 250],
    ])
    expect(body.docs[0].status_flags).toEqual(['producer'])
  })

  it('looks within a distance of a system, nearest first', async () => {
    const home = system('Hammel Terminal')
    const within = MARKETS.filter((m) => m.grain)
      .map(
        (m) =>
          [
            m.station,
            Math.hypot(system(m.station).x - home.x, system(m.station).y - home.y, system(m.station).z - home.z),
          ] as const,
      )
      .filter(([, d]) => d <= 500)
      .sort((a, b) => a[1] - b[1])
    const body = await get(
      `/markets?commodity=grain&side=supply&nearSystem=${encodeURIComponent(home.name)}&maxDistance=500&sort=distance`,
      'listMarkets',
    )
    expect(body.docs.map((d: { station: { name: string } }) => d.station.name)).toEqual(within.map(([name]) => name))
    expect(body.docs[0].distance).toBe(0)
  })

  it('needs nearSystem for distances, and a known system', async () => {
    await get('/markets?commodity=grain&sort=distance', 'listMarkets', 400)
    await get('/markets?commodity=grain&maxDistance=20', 'listMarkets', 400)
    await get('/markets?commodity=grain&nearSystem=Nowhere%20At%20All', 'listMarkets', 400)
  })

  it('leaves out markets with less than minQuantity', async () => {
    const body = await get('/markets?commodity=agronomictreatment&minQuantity=10000', 'listMarkets')
    expect(body.docs.map((d: { station: { name: string } }) => d.station.name)).toEqual([
      'Clebsch Oasis',
      "Duncan's Den",
    ])
  })
})

describe('GET /markets/black-markets', () => {
  interface Doc {
    station: { name: string }
    prohibited?: { symbol: string; name?: string }[]
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- checked against the spec
  const stationNames = (body: Record<string, any>) => (body.docs as Doc[]).map((d) => d.station.name)

  it('lists the stations with a black market, newest first, with what is illegal there', async () => {
    const body = await get('/markets/black-markets', 'listBlackMarkets')
    // Reported at the same moment: then by market id
    expect(stationNames(body)).toEqual(['Jaques Station', 'Clebsch Oasis', 'Riess Hub'])
    const [jaques, clebsch] = body.docs as Doc[]
    expect(clebsch?.prohibited).toEqual([
      { symbol: 'battleweapons', name: 'Battle Weapons', category: 'Weapons', rare: false },
      { symbol: 'slaves', name: 'Slaves', category: 'Slavery', rare: false },
    ])
    expect(jaques).not.toHaveProperty('prohibited')
    expect(body).not.toHaveProperty('commodity')
  })

  it('finds where a commodity is illegal, with its galactic average price', async () => {
    const slaves = await get('/markets/black-markets?illegal=Slaves&maxAge=30', 'listBlackMarkets')
    expect(stationNames(slaves)).toEqual(['Clebsch Oasis', 'Riess Hub', 'Ray Gateway'])
    expect(slaves.commodity).toMatchObject({ symbol: 'slaves' })
    expect(slaves).not.toHaveProperty('average_price')
    const grain = await get('/markets/black-markets?illegal=grain', 'listBlackMarkets')
    expect(stationNames(grain)).toEqual(['Riess Hub'])
    expect(grain.average_price).toBe(3000)
  })

  it('filters like the other market endpoints, and looks near a system', async () => {
    expect(stationNames(await get('/markets/black-markets?security=low&state=boom', 'listBlackMarkets'))).toEqual([
      'Clebsch Oasis',
    ])
    const home = system('Riess Hub')
    const near = await get(
      `/markets/black-markets?nearSystem=${encodeURIComponent(home.name)}&maxDistance=500`,
      'listBlackMarkets',
    )
    expect((near.docs as Doc[])[0]?.station.name).toBe('Riess Hub')
    await get('/markets/black-markets?illegal=unobtainium', 'listBlackMarkets', 400)
  })
})

describe('GET /markets/station', () => {
  it('gives a station’s market by category then name, with what is illegal there', async () => {
    const clebsch = station('Clebsch Oasis')
    const body = await get(`/markets/station?id=${String(clebsch._id)}`, 'getStationMarket')
    expect(body).toMatchObject({
      station: { _id: clebsch._id, name: 'Clebsch Oasis' },
      market_id: clebsch.market_id,
      updated_at: new Date(ctx.now.getTime() - DAY).toISOString(),
    })
    expect(body.commodities).toEqual([
      {
        commodity: { symbol: 'agronomictreatment', name: 'Agronomic Treatment', category: 'Chemicals', rare: false },
        buy_price: 0,
        sell_price: 8000,
        stock: 0,
        demand: 50000,
        mean_price: 3000,
        stock_bracket: 0,
        demand_bracket: 2,
      },
      {
        commodity: { symbol: 'grain', name: 'Grain', category: 'Foods', rare: false },
        buy_price: 200,
        sell_price: 180,
        stock: 900000,
        demand: 0,
        mean_price: 3000,
        stock_bracket: 3,
        demand_bracket: 0,
        status_flags: ['producer'],
      },
    ])
    expect(body.prohibited.map((c: { symbol: string }) => c.symbol)).toEqual(['battleweapons', 'slaves'])
  })

  it('leaves out a mean price the report didn’t give, and lists no illegal goods when it didn’t say', async () => {
    const hammel = station('Hammel Terminal')
    await ctx.db
      .updateTable('market_commodities')
      .set({ mean_price: 0, stock_bracket: null })
      .where('market_id', '=', hammel.market_id)
      .execute()
    const body = await get(`/markets/station?id=${String(hammel._id)}`, 'getStationMarket')
    expect(body.commodities[0]).not.toHaveProperty('mean_price')
    expect(body.commodities[0]).not.toHaveProperty('stock_bracket')
    expect(body.prohibited).toEqual([])
  })

  it('answers 404 for a station without a market, and 400 without an id', async () => {
    const without = ctx.fixtures.stations.find((s) => !MARKETS.some((m) => m.station === s.name))
    await get(`/markets/station?id=${String(without?._id)}`, 'getStationMarket', 404)
    await get('/markets/station?id=ffffffffffffffffffffffff', 'getStationMarket', 404)
    await get('/markets/station', 'getStationMarket', 400)
  })
})
