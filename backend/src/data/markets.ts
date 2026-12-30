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

/** A market id at or above this is a station built by colonisation (2025 on); older ids are below 3.97e9. */
export const COLONISED_MARKET_ID = 4_000_000_000

/** Which side of a commodity: stations buying it (demand, sell price) or selling it (stock, buy price). */
export type MarketSide = 'demand' | 'supply'

/** What statistics can be grouped by. */
export type MarketGroup = 'none' | 'security' | 'government' | 'economy' | 'state' | 'stationType' | 'origin'

/** Security levels: Criminal systems report one too, and those without one count as none. */
export type SecurityLevel = 'high' | 'medium' | 'low' | 'none'

export interface Commodity {
  id: number
  symbol: string
  name: string | null
  category: string | null
  rare: boolean
}

/** Which markets a query looks at. Lists match any of their values; every filter must match. */
export interface MarketFilter {
  /** markets seen at or after this */
  since: Date
  economies?: string[] | undefined
  /** with one economy: its strength in the station's economy mix at least this */
  minStrength?: number | undefined
  /** owner's active states; 'none' matches an owner with none */
  states?: string[] | undefined
  governments?: string[] | undefined
  securities?: SecurityLevel[] | undefined
  stationTypes?: string[] | undefined
  origin?: 'colonised' | 'original' | undefined
  minPopulation?: number | undefined
  maxPopulation?: number | undefined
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

/** A reference point for distances, and how far from it to look. */
export interface Nearby {
  x: number
  y: number
  z: number
  maxDistance: number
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

/** The coordinates of the system with this name (ignoring case), or null. */
export async function systemPosition(name: string): Promise<{ x: number; y: number; z: number } | null> {
  const row = await db
    .selectFrom('systems')
    .select(['x', 'y', 'z'])
    .where('name_lower', '=', name.toLowerCase())
    .executeTakeFirst()
  if (!row || row.x === null || row.y === null || row.z === null) return null
  return { x: row.x, y: row.y, z: row.z }
}

const SECURITY_LEVEL = sql<SecurityLevel>`case
  when m.system_security like '%high%' then 'high'
  when m.system_security like '%medium%' then 'medium'
  when m.system_security like '%low%' then 'low'
  else 'none' end`

const ORIGIN = sql<string>`case when m.market_id >= ${COLONISED_MARKET_ID} then 'colonised' else 'original' end`

/** The conditions of a filter on markets m joined to their stations st. */
function conditions(filter: MarketFilter): RawBuilder<unknown>[] {
  const where: RawBuilder<unknown>[] = [sql`m.updated_at >= ${filter.since}`]
  if (filter.economies) where.push(sql`st.economy = any(${filter.economies}::text[])`)
  if (filter.minStrength !== undefined && filter.economies?.length === 1) {
    where.push(sql`exists (select 1 from jsonb_array_elements(st.all_economies) e
      where lower(e->>'name') = ${filter.economies[0]} and (e->>'proportion')::float8 >= ${filter.minStrength})`)
  }
  if (filter.states) {
    const named = filter.states.filter((state) => state !== 'none')
    const anyState = sql`exists (select 1 from jsonb_array_elements(m.owner_active_states) e
      where e->>'state' = any(${named}::text[]))`
    where.push(
      filter.states.includes('none') ? sql`(jsonb_array_length(m.owner_active_states) = 0 or ${anyState})` : anyState,
    )
  }
  if (filter.governments) where.push(sql`m.system_government = any(${filter.governments}::text[])`)
  if (filter.securities) where.push(sql`${SECURITY_LEVEL} = any(${filter.securities}::text[])`)
  if (filter.stationTypes) where.push(sql`st.type = any(${filter.stationTypes}::text[])`)
  if (filter.origin) where.push(sql`${ORIGIN} = ${filter.origin}`)
  if (filter.minPopulation !== undefined) where.push(sql`m.system_population >= ${filter.minPopulation}`)
  if (filter.maxPopulation !== undefined) where.push(sql`m.system_population <= ${filter.maxPopulation}`)
  return where
}

/** The values a market is grouped under: one, except by state, where it is under each of its owner's. */
function groupValues(group: MarketGroup): RawBuilder<string> {
  switch (group) {
    case 'none':
      return sql<string>`select 'all'`
    case 'security':
      return sql<string>`select ${SECURITY_LEVEL}`
    case 'government':
      return sql<string>`select coalesce(m.system_government, 'unknown')`
    case 'economy':
      return sql<string>`select coalesce(st.economy, 'unknown')`
    case 'stationType':
      return sql<string>`select coalesce(st.type, 'unknown')`
    case 'origin':
      return sql<string>`select ${ORIGIN}`
    case 'state':
      return sql<string>`select e->>'state' from jsonb_array_elements(m.owner_active_states) e
        union all select 'none' where jsonb_array_length(m.owner_active_states) = 0`
  }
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
    from t group by value order by value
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
  const distance = near
    ? sql<number>`sqrt(power(sy.x - ${near.x}, 2) + power(sy.y - ${near.y}, 2) + power(sy.z - ${near.z}, 2))`
    : sql<number | null>`null::float8`
  if (near) {
    // A box first, which the coordinate indexes can use, then the sphere
    const r = near.maxDistance
    where.push(sql`sy.x between ${near.x - r} and ${near.x + r} and sy.y between ${near.y - r} and ${near.y + r}
      and sy.z between ${near.z - r} and ${near.z + r} and ${distance} <= ${r}`)
  }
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
      distance: row.distance === null ? null : Math.round(row.distance * 100) / 100,
    })),
  }
}
