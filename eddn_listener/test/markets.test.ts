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

// Markets (EDDN commodity/3): the latest market of each known station replaces the one
// before, with a snapshot of the station's owner and system; older, unknown-station, carrier
// and Legacy messages are turned away; markets not reported for 30 days are deleted.

import path from 'node:path'

import { sql, type Kysely } from 'kysely'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { databaseSettings, postgresEnv, type Database } from '@elitebgs/db'
import { freshSchema, loadRows, readFixtureRows } from '@elitebgs/db/testing'
import { loadEnv } from '@elitebgs/service/env'

import type * as DbModule from '../src/db.ts'
import type * as JournalModule from '../src/journal/index.ts'
import type * as MarketDataModule from '../src/data/markets.ts'

const TEST_SCHEMA = 'test_eddn_listener'
const root = path.join(import.meta.dirname, '..', '..')
const fixtures = readFixtureRows(path.join(root, 'test', 'fixtures', 'db'))

const SEEN = new Date('2026-12-19T21:00:00Z')
const HEADER = {
  softwareName: 'E:D Market Connector [Windows]',
  softwareVersion: '6.1.2',
  gameversion: 'CAPI-Live-market',
}

let dbModule: typeof DbModule
let journalModule: typeof JournalModule
let marketData: (typeof MarketDataModule)['marketData']
let db: Kysely<Database>
let closeSetup: () => Promise<void>
let journal: JournalModule.Journal
let now = SEEN.getTime()

// A station of the fixtures with an owner present in its system, and that owner's states
let station: { market_id: string; name: string; system: string; owner: string }
let presence: { active_states: unknown; pending_states: unknown }
let system: { security: string | null; government: string | null; population: string | null }

beforeAll(async () => {
  loadEnv(path.join(import.meta.dirname, '..'))
  process.env.POSTGRES_SCHEMA = TEST_SCHEMA
  process.env.BUGSNAG_ENABLED = 'false'
  const env = z.object(postgresEnv).parse(process.env)
  const setup = await freshSchema({ ...databaseSettings(env, 'elitebgs-listener-test'), schema: TEST_SCHEMA })
  db = setup.db
  closeSetup = setup.close
  await loadRows(setup, fixtures)

  dbModule = await import('../src/db.ts')
  await dbModule.checkDatabase()
  journalModule = await import('../src/journal/index.ts')
  marketData = (await import('../src/data/markets.ts')).marketData
  journal = new journalModule.Journal({ now: () => now })

  const row = await db
    .selectFrom('stations as st')
    .innerJoin('faction_presence as fp', (join) =>
      join.onRef('fp.system_id', '=', 'st.system_id').onRef('fp.faction_id', '=', 'st.controlling_minor_faction_id'),
    )
    .innerJoin('systems as sy', 'sy._id', 'st.system_id')
    .select([
      'st.market_id',
      'st.name',
      'sy.name as system',
      'st.controlling_minor_faction_id as owner',
      'fp.active_states',
      'fp.pending_states',
      'sy.security',
      'sy.government',
      'sy.population',
    ])
    .where(sql`jsonb_array_length(fp.active_states)`, '>', 0)
    .orderBy('st._id')
    .executeTakeFirstOrThrow()
  station = { market_id: row.market_id, name: row.name, system: row.system, owner: row.owner ?? '' }
  presence = { active_states: row.active_states, pending_states: row.pending_states }
  system = { security: row.security, government: row.government, population: row.population }
})

afterAll(async () => {
  await dbModule.closeDb()
  await closeSetup()
})

beforeEach(async () => {
  now = SEEN.getTime()
  await db.deleteFrom('markets').execute()
})

function commodity(name: string, values: Partial<Record<string, unknown>> = {}) {
  return {
    name,
    meanPrice: 3000,
    buyPrice: 0,
    stock: 0,
    stockBracket: 0,
    sellPrice: 3600,
    demand: 5000,
    demandBracket: 2,
    ...values,
  }
}

function market(timestamp: Date, commodities: unknown[], extra: Record<string, unknown> = {}) {
  return {
    systemName: station.system,
    stationName: station.name,
    marketId: Number(station.market_id),
    timestamp: timestamp.toISOString(),
    commodities,
    ...extra,
  }
}

async function stored() {
  const head = await db.selectFrom('markets').selectAll().where('market_id', '=', station.market_id).executeTakeFirst()
  const rows = await db
    .selectFrom('market_commodities as mc')
    .innerJoin('commodities as c', 'c.id', 'mc.commodity_id')
    .select([
      'c.symbol',
      'c.name',
      'mc.buy_price',
      'mc.sell_price',
      'mc.stock',
      'mc.demand',
      'mc.stock_bracket',
      'mc.demand_bracket',
      'mc.status_flags',
    ])
    .where('mc.market_id', '=', station.market_id)
    .orderBy('c.symbol')
    .execute()
  return { head, rows }
}

function rejected(reason: string): number {
  return journalModule.rejections[reason] ?? 0
}

describe('market messages', () => {
  it('stores a known station’s market with the owner’s states and the system as they are', async () => {
    await journal.trackMarket(
      market(
        SEEN,
        [
          commodity('agronomictreatment', { statusFlags: ['Consumer'] }),
          commodity('Grain', {
            buyPrice: 240,
            stock: 900000,
            stockBracket: 3,
            sellPrice: 220,
            demand: 0,
            demandBracket: '',
          }),
          commodity('brandnewgood'),
          // Neither bought nor sold, and no flags: not stored
          commodity('coffee', { demand: 0, demandBracket: 0 }),
          // Not bought or sold now, but consumed here: stored
          commodity('water', { demand: 0, demandBracket: 0, statusFlags: ['Consumer'] }),
          commodity('not a symbol!'),
        ],
        { prohibited: ['Slaves', 'slaves'] },
      ),
      HEADER,
    )
    const { head, rows } = await stored()
    expect(head).toMatchObject({
      updated_at: SEEN,
      prohibited: ['slaves'],
      controlling_minor_faction_id: station.owner,
      owner_active_states: presence.active_states,
      owner_pending_states: presence.pending_states,
      system_security: system.security,
      system_government: system.government,
      system_population: system.population,
    })
    expect(rows).toEqual([
      {
        symbol: 'agronomictreatment',
        name: 'Agronomic Treatment',
        buy_price: 0,
        sell_price: 3600,
        stock: 0,
        demand: 5000,
        stock_bracket: 0,
        demand_bracket: 2,
        status_flags: ['consumer'],
      },
      // A symbol FDevIDs doesn't list is added without a name; one that isn't a symbol is left out
      {
        symbol: 'brandnewgood',
        name: null,
        buy_price: 0,
        sell_price: 3600,
        stock: 0,
        demand: 5000,
        stock_bracket: 0,
        demand_bracket: 2,
        status_flags: null,
      },
      {
        symbol: 'grain',
        name: 'Grain',
        buy_price: 240,
        sell_price: 220,
        stock: 900000,
        demand: 0,
        stock_bracket: 3,
        demand_bracket: null,
        status_flags: null,
      },
      {
        symbol: 'water',
        name: 'Water',
        buy_price: 0,
        sell_price: 3600,
        stock: 0,
        demand: 0,
        stock_bracket: 0,
        demand_bracket: 0,
        status_flags: ['consumer'],
      },
    ])
  })

  it('adds at most 10 unknown commodities from one message', async () => {
    const names = Array.from({ length: 15 }, (_, i) => `capgood${String(i).padStart(2, '0')}`)
    await journal.trackMarket(market(SEEN, [commodity('grain'), ...names.map((name) => commodity(name))]), HEADER)
    const { rows } = await stored()
    expect(rows.map((row) => row.symbol)).toEqual([...names.slice(0, 10), 'grain'])
  })

  it('replaces the whole market with a newer message, and ignores an older one', async () => {
    await journal.trackMarket(market(SEEN, [commodity('agronomictreatment'), commodity('grain')]), HEADER)
    const later = new Date(SEEN.getTime() + 60_000)
    now = later.getTime()
    await journal.trackMarket(market(later, [commodity('agronomictreatment', { sellPrice: 7000 })]), HEADER)
    expect((await stored()).rows.map((row) => [row.symbol, row.sell_price])).toEqual([['agronomictreatment', 7000]])

    const before = rejected('market-not-newer')
    await journal.trackMarket(market(SEEN, [commodity('grain')]), HEADER)
    expect(rejected('market-not-newer')).toBe(before + 1)
    const { head, rows } = await stored()
    expect(head?.updated_at).toEqual(later)
    expect(rows.map((row) => row.symbol)).toEqual(['agronomictreatment'])
  })

  it('accepts journal game versions 4 and later as well as CAPI-Live', async () => {
    await journal.trackMarket(market(SEEN, [commodity('grain')]), { ...HEADER, gameversion: '4.5.0.2' })
    expect((await stored()).rows).toHaveLength(1)
  })

  it.each([
    ['legacy-game-version', () => market(SEEN, [commodity('grain')]), { ...HEADER, gameversion: 'CAPI-Legacy-market' }],
    ['legacy-game-version', () => market(SEEN, [commodity('grain')]), { ...HEADER, gameversion: '3.8.0.407' }],
    ['fleet-carrier', () => market(SEEN, [commodity('grain')], { carrierDockingAccess: 'all' }), HEADER],
    ['fleet-carrier', () => market(SEEN, [commodity('grain')], { stationType: 'FleetCarrier' }), HEADER],
    [
      'construction-site',
      () => market(SEEN, [commodity('grain')], { stationType: 'PlanetaryConstructionDepot' }),
      HEADER,
    ],
    ['invalid-message', () => market(SEEN, [commodity('grain', { sellPrice: -1 })]), HEADER],
    ['invalid-message', () => market(SEEN, [commodity('grain', { demandBracket: 7 })]), HEADER],
  ])('turns away %s', async (reason, message, header) => {
    const before = rejected(reason)
    await journal.trackMarket(message(), header)
    expect(rejected(reason)).toBe(before + 1)
    expect((await stored()).head).toBeUndefined()
  })

  it('turns away a market of a station it doesn’t know', async () => {
    const before = rejected('market-station-unknown')
    await journal.trackMarket({ ...market(SEEN, [commodity('grain')]), marketId: 3700000001 }, HEADER)
    expect(rejected('market-station-unknown')).toBe(before + 1)
  })

  it.each([
    ['fleet-carrier', 'T5G-70Z'],
    ['construction-site', 'Orbital Construction Site: Kraumes Progress'],
    ['construction-site', '$EXT_PANEL_ColonisationShip; Chapman Beacon'],
  ])('counts an unknown station named like a carrier or construction site as %s', async (reason, stationName) => {
    const before = rejected(reason)
    await journal.trackMarket({ ...market(SEEN, [commodity('grain')]), marketId: 3700000002, stationName }, HEADER)
    expect(rejected(reason)).toBe(before + 1)
  })

  it('stores a market from a Spansh dump, without mean prices or brackets, naming prohibited goods', async () => {
    const { toStockMessages } = await import('../src/spansh/convert.ts')
    const names = await marketData.commoditySymbolsByName()
    const record = {
      id64: 1,
      name: station.system,
      coords: { x: 0, y: 0, z: 0 },
      stations: [
        {
          id: Number(station.market_id),
          name: station.name,
          market: {
            updateTime: SEEN.toISOString(),
            commodities: [{ name: 'Gold', symbol: 'Gold', demand: 0, supply: 1200, buyPrice: 46012, sellPrice: 45800 }],
            prohibitedCommodities: ['Narcotics', 'Battle Weapons'],
          },
        },
      ],
    }
    const { markets } = toStockMessages(record, new Set([Number(station.market_id)]), (name) =>
      names.get(name.toLowerCase()),
    )
    const spansh = new journalModule.Journal({ now: () => now, source: 'Spansh', trustedSource: true })
    for (const { message, header } of markets) await spansh.trackMarket(message, header)
    const { head, rows } = await stored()
    expect(head?.prohibited).toEqual(['basicnarcotics', 'battleweapons'])
    expect(rows).toEqual([
      {
        symbol: 'gold',
        name: 'Gold',
        buy_price: 46012,
        sell_price: 45800,
        stock: 1200,
        demand: 0,
        stock_bracket: null,
        demand_bracket: null,
        status_flags: null,
      },
    ])
    const mean = await db
      .selectFrom('market_commodities')
      .select('mean_price')
      .where('market_id', '=', station.market_id)
      .executeTakeFirst()
    expect(mean?.mean_price).toBe(0)
  })

  it('turns away a market older than 30 days', async () => {
    const before = rejected('market-too-old')
    now = SEEN.getTime() + 31 * 24 * 60 * 60 * 1000
    await journal.trackMarket(market(SEEN, [commodity('grain')]), HEADER)
    expect(rejected('market-too-old')).toBe(before + 1)
    expect((await stored()).head).toBeUndefined()
  })
})

describe('deleting old markets', () => {
  it('deletes markets not reported for 30 days, with their commodities', async () => {
    await journal.trackMarket(market(SEEN, [commodity('grain'), commodity('coffee')]), HEADER)
    now = SEEN.getTime() + 29 * 24 * 60 * 60 * 1000
    expect(await journal.deleteOldMarkets()).toBe(0)
    now = SEEN.getTime() + 31 * 24 * 60 * 60 * 1000
    expect(await journal.deleteOldMarkets()).toBe(1)
    const { head, rows } = await stored()
    expect(head).toBeUndefined()
    expect(rows).toEqual([])
  })

  it('deletes in batches until none are left', async () => {
    await journal.trackMarket(market(SEEN, [commodity('grain')]), HEADER)
    now = SEEN.getTime() + 31 * 24 * 60 * 60 * 1000
    expect(await marketData.deleteMarketsBefore(new Date(now), 1)).toBe(1)
    expect(await marketData.deleteMarketsBefore(new Date(now), 1)).toBe(0)
  })
})
