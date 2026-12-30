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

// Queries on station outfitting and shipyards: the modules (outfitting) or ships (shipyards)
// each station sells as of its latest report, with a snapshot of its owner's states and its
// system when it was seen, and the modules and ships themselves. Each station's report is one
// row with an array of ids (GIN-indexed), so "stations selling all of these" is one
// containment test.

import { sql } from 'kysely'

import type { ActiveState, FactionId, StationId, SystemId } from '@elitebgs/db'

import { db } from '../db.ts'
import {
  conditions,
  groupOrder,
  groupValues,
  nearness,
  ORIGIN,
  roundDistance,
  SECURITY_LEVEL,
  type Nearby,
  type SecurityLevel,
  type SnapshotFilter,
  type SnapshotGroup,
} from './snapshots.ts'

/** Outfitting (modules) or a shipyard (ships). */
export type StockKind = 'outfitting' | 'shipyard'

// The table of each kind and its id column: fixed names, never from a request
const TABLES = {
  outfitting: { table: sql.raw('outfitting'), ids: sql.raw('m.module_ids') },
  shipyard: { table: sql.raw('shipyards'), ids: sql.raw('m.ship_ids') },
} as const

export interface Module {
  id: number
  symbol: string
  name: string | null
  category: string | null
  mount: string | null
  guidance: string | null
  ship: string | null
  size: number | null
  rating: string | null
  entitlement: string | null
}

export interface Ship {
  id: number
  symbol: string
  name: string | null
  entitlement: string | null
}

export interface StockGroupStats {
  value: string
  stations: number
  selling: number
}

export interface StockListing {
  market_id: string
  station_id: StationId
  station_name: string
  station_type: string | null
  station_economy: string | null
  distance_from_star: number | null
  system_id: SystemId | null
  system_name: string | null
  distance: number | null
  updated_at: Date
  owner_id: FactionId | null
  owner_name: string | null
  owner_active_states: ActiveState[]
  security_level: SecurityLevel
  government: string | null
  population: string | null
  origin: 'colonised' | 'original'
}

export type StockSort = 'distance' | 'updated' | 'arrival'

const MODULE_COLUMNS = [
  'id',
  'symbol',
  'name',
  'category',
  'mount',
  'guidance',
  'ship',
  'size',
  'rating',
  'entitlement',
] as const

/** Every module, by category, then name, size and rating. */
export async function listModules(): Promise<Module[]> {
  return db
    .selectFrom('modules')
    .select(MODULE_COLUMNS)
    .orderBy(sql`category nulls last`)
    .orderBy(sql`coalesce(name, symbol)`)
    .orderBy(sql`size nulls last`)
    .orderBy(sql`rating nulls last`)
    .execute()
}

/** Every ship, by name. */
export async function listShips(): Promise<Ship[]> {
  return db
    .selectFrom('ships')
    .select(['id', 'symbol', 'name', 'entitlement'])
    .orderBy(sql`coalesce(name, symbol)`)
    .execute()
}

/** The modules with these symbols (lower case), in no particular order. */
export async function findModules(symbols: readonly string[]): Promise<Module[]> {
  if (symbols.length === 0) return []
  return db.selectFrom('modules').select(MODULE_COLUMNS).where('symbol', 'in', symbols).execute()
}

/** The ships with these symbols (lower case), in no particular order. */
export async function findShips(symbols: readonly string[]): Promise<Ship[]> {
  if (symbols.length === 0) return []
  return db.selectFrom('ships').select(['id', 'symbol', 'name', 'entitlement']).where('symbol', 'in', symbols).execute()
}

/**
 * For each group of the stations whose report matches the filter: how many there are, and how
 * many sell every one of these ids.
 */
export async function stockStats(
  kind: StockKind,
  ids: readonly number[],
  group: SnapshotGroup,
  filter: SnapshotFilter,
): Promise<{ stations: number; groups: StockGroupStats[] }> {
  const { table, ids: column } = TABLES[kind]
  const result = await sql<{ value: string; stations: number; selling: number; total: number }>`
    with m as (
      select m.*, st.economy, st.type, st.all_economies, ${column} @> ${ids}::smallint[] as sells
      from ${table} m join stations st on st.market_id = m.market_id
      where ${sql.join(conditions(filter), sql` and `)}
    )
    select g.value, count(*)::int as stations, count(*) filter (where m.sells)::int as selling,
      (select count(*)::int from m) as total
    from m as m
    join stations st on st.market_id = m.market_id
    cross join lateral (${groupValues(group)}) as g(value)
    group by g.value order by ${groupOrder(group)}
  `.execute(db)
  return {
    stations: result.rows.length > 0 ? Number(result.rows[0]?.total) : 0,
    groups: result.rows.map((row) => ({
      value: row.value,
      stations: row.stations,
      selling: row.selling,
    })),
  }
}

/**
 * A page of the stations whose report matches the filter and sells every one of these ids:
 * nearest first (with a system to search near), else newest report first, or nearest the
 * arrival star.
 */
export async function findStockStations(
  kind: StockKind,
  ids: readonly number[],
  filter: SnapshotFilter,
  options: { near?: Nearby | undefined; sort: StockSort; page: number; limit: number },
): Promise<{ total: number; listings: StockListing[] }> {
  const { table, ids: column } = TABLES[kind]
  const where = conditions(filter)
  where.push(sql`${column} @> ${ids}::smallint[]`)
  const { distance, within } = nearness(options.near)
  if (within) where.push(within)
  const order = {
    distance: options.near ? sql`${distance} asc` : sql`m.updated_at desc`,
    updated: sql`m.updated_at desc`,
    arrival: sql`st.distance_from_star asc nulls last`,
  }[options.sort]
  const result = await sql<StockListing & { total: string }>`
    select m.market_id, st._id as station_id, st.name as station_name, st.type as station_type,
      st.economy as station_economy, st.distance_from_star, sy._id as system_id, sy.name as system_name,
      ${distance} as distance, m.updated_at, m.controlling_minor_faction_id as owner_id, f.name as owner_name,
      m.owner_active_states, ${SECURITY_LEVEL} as security_level, m.system_government as government,
      m.system_population as population, ${ORIGIN} as origin, count(*) over () as total
    from ${table} m
    join stations st on st.market_id = m.market_id
    left join systems sy on sy._id = st.system_id
    left join factions f on f._id = m.controlling_minor_faction_id
    where ${sql.join(where, sql` and `)}
    order by ${order}, m.market_id
    limit ${options.limit} offset ${(options.page - 1) * options.limit}
  `.execute(db)
  return {
    total: result.rows.length > 0 ? Number(result.rows[0]?.total) : 0,
    listings: result.rows.map(({ total: _total, ...row }) => ({ ...row, distance: roundDistance(row.distance) })),
  }
}

/** What one station sells, as of its latest report: the ids and when, or null with no report. */
export async function stationStock(
  kind: StockKind,
  stationId: StationId,
): Promise<{ market_id: string; station_name: string; updated_at: Date; ids: number[] } | null> {
  const { table, ids: column } = TABLES[kind]
  const result = await sql<{ market_id: string; station_name: string; updated_at: Date; ids: number[] }>`
    select m.market_id, st.name as station_name, m.updated_at, ${column} as ids
    from ${table} m join stations st on st.market_id = m.market_id
    where st._id = ${stationId}
  `.execute(db)
  return result.rows[0] ?? null
}
