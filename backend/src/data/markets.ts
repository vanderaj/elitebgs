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

// Queries on station markets: each station's latest market (markets, with a snapshot of its
// owner's states and its system when it was seen) and its commodities (market_commodities).
// Prices and quantities are aggregated here, in PostgreSQL, so a request moves a few rows.

import { sql, type RawBuilder } from 'kysely'

import type { ActiveState, FactionId, StationId, SystemId } from '@elitebgs/db'

import { db } from '../db.ts'
import {
  conditions,
  findReportedStations,
  groupOrder,
  groupValues,
  nearness,
  ORIGIN,
  roundDistance,
  SECURITY_LEVEL,
  type Nearby,
  type ReportedStation,
  type ReportSort,
  type SecurityLevel,
  type SnapshotFilter,
  type SnapshotGroup,
} from './snapshots.ts'

export { COLONISED_MARKET_ID, systemPosition, type Nearby, type SecurityLevel } from './snapshots.ts'

/** Which markets a query looks at. */
export type MarketFilter = SnapshotFilter

/** What statistics can be grouped by. */
export type MarketGroup = SnapshotGroup

/** Which side of a commodity: stations buying it (demand, sell price) or selling it (stock, buy price). */
export type MarketSide = 'demand' | 'supply'

export interface Commodity {
  id: number
  symbol: string
  name: string | null
  category: string | null
  rare: boolean
}

export interface Quartiles {
  min: number
  p25: number
  median: number
  p75: number
  max: number
}

export interface MarketGroupStats {
  value: string
  markets: number
  trading: number
  price: Quartiles | null
  quantity: Quartiles | null
}

export interface MarketListing {
  market_id: string
  station_id: StationId
  station_name: string
  station_type: string | null
  station_economy: string | null
  system_id: SystemId | null
  system_name: string | null
  distance: number | null
  price: number
  quantity: number
  bracket: number | null
  status_flags: string[] | null
  updated_at: Date
  owner_id: FactionId | null
  owner_name: string | null
  owner_active_states: ActiveState[]
  security_level: SecurityLevel
  government: string | null
  population: string | null
  origin: 'colonised' | 'original'
}

/** One commodity of a station's market. */
export interface StationCommodity {
  commodity: Commodity
  buy_price: number
  sell_price: number
  mean_price: number
  stock: number
  demand: number
  stock_bracket: number | null
  demand_bracket: number | null
  status_flags: string[] | null
}

/** A station's latest market, its commodities by category then name; null when none is stored. */
export async function stationMarket(stationId: StationId): Promise<{
  market_id: string
  station_name: string
  updated_at: Date
  prohibited: string[] | null
  commodities: StationCommodity[]
} | null> {
  const head = await db
    .selectFrom('markets as m')
    .innerJoin('stations as st', 'st.market_id', 'm.market_id')
    .select(['m.market_id', 'st.name as station_name', 'm.updated_at', 'm.prohibited'])
    .where('st._id', '=', stationId)
    .executeTakeFirst()
  if (!head) return null
  const rows = await db
    .selectFrom('market_commodities as mc')
    .innerJoin('commodities as c', 'c.id', 'mc.commodity_id')
    .select([
      'c.id',
      'c.symbol',
      'c.name',
      'c.category',
      'c.rare',
      'mc.buy_price',
      'mc.sell_price',
      'mc.mean_price',
      'mc.stock',
      'mc.demand',
      'mc.stock_bracket',
      'mc.demand_bracket',
      'mc.status_flags',
    ])
    .where('mc.market_id', '=', head.market_id)
    .orderBy(sql`c.category nulls last`)
    .orderBy(sql`coalesce(c.name, c.symbol)`)
    .execute()
  return {
    ...head,
    commodities: rows.map(({ id, symbol, name, category, rare, ...values }) => ({
      commodity: { id, symbol, name, category, rare },
      ...values,
    })),
  }
}

/** Every commodity, by category then name. */
export async function listCommodities(): Promise<Commodity[]> {
  return db
    .selectFrom('commodities')
    .select(['id', 'symbol', 'name', 'category', 'rare'])
    .orderBy(sql`category nulls last`)
    .orderBy(sql`coalesce(name, symbol)`)
    .execute()
}

/** The commodity with this symbol or name (ignoring case and spaces), or null. */
export async function findCommodity(text: string): Promise<Commodity | null> {
  const key = text.toLowerCase().replace(/[\s_-]+/g, '')
  const row = await db
    .selectFrom('commodities')
    .select(['id', 'symbol', 'name', 'category', 'rare'])
    .where((eb) => eb.or([eb('symbol', '=', key), eb(sql`regexp_replace(lower(name), '[\\s_-]+', '', 'g')`, '=', key)]))
    .orderBy('id')
    .executeTakeFirst()
  return row ?? null
}

/** The columns of a side: its price and quantity, and when a market counts as trading. */
function sideColumns(side: MarketSide) {
  return side === 'demand'
    ? {
        price: sql.ref('mc.sell_price'),
        quantity: sql.ref('mc.demand'),
        bracket: sql.ref('mc.demand_bracket'),
        trading: sql`mc.demand > 1 and mc.sell_price > 0`,
      }
    : {
        price: sql.ref('mc.buy_price'),
        quantity: sql.ref('mc.stock'),
        bracket: sql.ref('mc.stock_bracket'),
        trading: sql`mc.stock > 0 and mc.buy_price > 0`,
      }
}

function quartiles(prefix: string, row: Record<string, unknown>): Quartiles | null {
  if (row[`${prefix}_min`] === null) return null
  const value = (key: string) => Math.round(Number(row[`${prefix}_${key}`]))
  return { min: value('min'), p25: value('p25'), median: value('median'), p75: value('p75'), max: value('max') }
}

/**
 * For each group of the markets matching the filter: how many there are, how many trade the
 * commodity on this side, and the quartiles of their prices and quantities.
 */
export async function marketStats(
  commodityId: number,
  side: MarketSide,
  group: MarketGroup,
  filter: MarketFilter,
): Promise<{ markets: number; groups: MarketGroupStats[] }> {
  const s = sideColumns(side)
  const stat = (column: RawBuilder<unknown>, prefix: string) => sql`
    min(${column}) as ${sql.raw(`${prefix}_min`)},
    percentile_cont(0.25) within group (order by ${column}) as ${sql.raw(`${prefix}_p25`)},
    percentile_cont(0.5) within group (order by ${column}) as ${sql.raw(`${prefix}_median`)},
    percentile_cont(0.75) within group (order by ${column}) as ${sql.raw(`${prefix}_p75`)},
    max(${column}) as ${sql.raw(`${prefix}_max`)}`
  const result = await sql<Record<string, unknown>>`
    with m as (
      select m.*, st.economy, st.type, st.all_economies
      from markets m join stations st on st.market_id = m.market_id
      where ${sql.join(conditions(filter), sql` and `)}
    ),
    t as (
      select g.value, m.market_id, tr.price, tr.quantity
      from m as m
      join stations st on st.market_id = m.market_id
      cross join lateral (${groupValues(group)}) as g(value)
      left join lateral (
        select ${s.price} as price, ${s.quantity} as quantity from market_commodities mc
        where mc.market_id = m.market_id and mc.commodity_id = ${commodityId} and ${s.trading}
      ) tr on true
    )
    select value, count(*)::int as markets, count(price)::int as trading,
      ${stat(sql.ref('price'), 'price')}, ${stat(sql.ref('quantity'), 'quantity')},
      (select count(*)::int from m) as total
    from t as g group by g.value order by ${groupOrder(group)}
  `.execute(db)
  const markets = result.rows.length > 0 ? Number(result.rows[0]?.total) : 0
  return {
    markets,
    groups: result.rows.map((row) => ({
      value: String(row.value),
      markets: Number(row.markets),
      trading: Number(row.trading),
      price: quartiles('price', row),
      quantity: quartiles('quantity', row),
    })),
  }
}

export type MarketSort = 'price' | 'distance' | 'quantity' | 'updated'

/**
 * A page of the markets matching the filter that trade the commodity on this side: best price
 * first (highest a station pays, lowest it asks), or by distance, quantity or age.
 */
export async function findMarketListings(
  commodityId: number,
  side: MarketSide,
  filter: MarketFilter,
  options: {
    near?: Nearby | undefined
    minQuantity?: number | undefined
    sort: MarketSort
    page: number
    limit: number
  },
): Promise<{ total: number; listings: MarketListing[] }> {
  const s = sideColumns(side)
  const where = conditions(filter)
  where.push(sql`mc.commodity_id = ${commodityId} and ${s.trading}`)
  if (options.minQuantity !== undefined) where.push(sql`${s.quantity} >= ${options.minQuantity}`)
  const near = options.near
  const { distance, within } = nearness(near)
  if (within) where.push(within)
  const best = side === 'demand' ? sql`${s.price} desc` : sql`${s.price} asc`
  const order = {
    price: best,
    distance: near ? sql`${distance} asc` : best,
    quantity: sql`${s.quantity} desc`,
    updated: sql`m.updated_at desc`,
  }[options.sort]
  const result = await sql<MarketListing & { total: string }>`
    select m.market_id, st._id as station_id, st.name as station_name, st.type as station_type,
      st.economy as station_economy, sy._id as system_id, sy.name as system_name,
      ${distance} as distance, ${s.price} as price, ${s.quantity} as quantity, ${s.bracket} as bracket,
      mc.status_flags, m.updated_at, m.controlling_minor_faction_id as owner_id, f.name as owner_name,
      m.owner_active_states, ${SECURITY_LEVEL} as security_level, m.system_government as government,
      m.system_population as population, ${ORIGIN} as origin, count(*) over () as total
    from markets m
    join stations st on st.market_id = m.market_id
    join market_commodities mc on mc.market_id = m.market_id
    left join systems sy on sy._id = st.system_id
    left join factions f on f._id = m.controlling_minor_faction_id
    where ${sql.join(where, sql` and `)}
    order by ${order}, m.market_id
    limit ${options.limit} offset ${(options.page - 1) * options.limit}
  `.execute(db)
  return {
    total: result.rows.length > 0 ? Number(result.rows[0]?.total) : 0,
    listings: result.rows.map(({ total: _total, ...row }) => ({
      ...row,
      distance: roundDistance(row.distance),
    })),
  }
}

/** A station with a black market, and the commodities its market reported as illegal there (null: not reported). */
export type BlackMarket = ReportedStation & { prohibited: string[] | null }

/**
 * A page of the stations with a black market whose market report matches the filter, and
 * that report this commodity (symbol) as illegal when one is given.
 */
export async function findBlackMarkets(
  filter: MarketFilter,
  options: { near?: Nearby | undefined; sort: ReportSort; page: number; limit: number; illegal?: string | undefined },
): Promise<{ total: number; listings: BlackMarket[] }> {
  const extra = [sql`'blackmarket' = any(st.services)`]
  if (options.illegal !== undefined) extra.push(sql`m.prohibited @> array[${options.illegal}]::text[]`)
  const { total, listings } = await findReportedStations(sql.raw('markets'), extra, filter, {
    ...options,
    columns: sql`m.prohibited`,
  })
  return {
    total,
    listings: listings.map(({ extra: prohibited, ...station }) => ({
      ...station,
      prohibited: Array.isArray(prohibited) ? prohibited.filter((p): p is string => typeof p === 'string') : null,
    })),
  }
}

/**
 * The median of the galactic average price (FDev's mean price) that markets list for a
 * commodity, or null when none lists it.
 */
export async function galacticAveragePrice(commodityId: number): Promise<number | null> {
  const result = await sql<{ price: number | null }>`
    select percentile_cont(0.5) within group (order by mean_price) as price
    from market_commodities where commodity_id = ${commodityId} and mean_price > 0
  `.execute(db)
  const price = result.rows[0]?.price
  return price === null || price === undefined ? null : Math.round(price)
}
