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

// What markets, outfitting and shipyards share: each keeps a station's latest report with a
// snapshot of the station's situation when it was seen (its owner's states, its system's
// security, government and population), and they are filtered, grouped and searched by
// distance the same way. The SQL here expects the report table as `m` and its station as `st`.

import { sql, type RawBuilder } from 'kysely'

import type { ActiveState, FactionId, StationId, SystemId } from '@elitebgs/db'

import { db } from '../db.ts'

/** A market id at or above this is a station built by colonisation (2025 on); older ids are below 3.97e9. */
export const COLONISED_MARKET_ID = 4_000_000_000

/** Security levels: Criminal systems report one too, and those without one count as none. */
export type SecurityLevel = 'high' | 'medium' | 'low' | 'none'

/** What statistics can be grouped by. */
export type SnapshotGroup = 'none' | 'security' | 'government' | 'economy' | 'state' | 'stationType' | 'origin'

/** Which reports a query looks at. Lists match any of their values; every filter must match. */
export interface SnapshotFilter {
  /** reports seen at or after this */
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

/** A reference point for distances, and how far from it to look. */
export interface Nearby {
  x: number
  y: number
  z: number
  maxDistance: number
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

export const SECURITY_LEVEL = sql<SecurityLevel>`case
  when m.system_security like '%high%' then 'high'
  when m.system_security like '%medium%' then 'medium'
  when m.system_security like '%low%' then 'low'
  else 'none' end`

/** Security levels from least to most policed, then none: the order groups are listed in. */
export const SECURITY_ORDER: readonly SecurityLevel[] = ['low', 'medium', 'high', 'none']

/**
 * How to order groups of reports by their value g.value: security levels low to high then
 * none, anything else alphabetically.
 */
export function groupOrder(group: SnapshotGroup): RawBuilder<unknown> {
  return group === 'security' ? sql`array_position(${SECURITY_ORDER}::text[], g.value), g.value` : sql`g.value`
}

export const ORIGIN = sql<
  'colonised' | 'original'
>`case when m.market_id >= ${COLONISED_MARKET_ID} then 'colonised' else 'original' end`

/** The conditions of a filter on reports m joined to their stations st. */
export function conditions(filter: SnapshotFilter): RawBuilder<unknown>[] {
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

/** The values a report is grouped under: one, except by state, where it is under each of its owner's. */
export function groupValues(group: SnapshotGroup): RawBuilder<string> {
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

/**
 * The distance of system sy from a point (null without one), and the condition that it is
 * within reach: a box first, which the coordinate indexes can use, then the sphere.
 */
export function nearness(near: Nearby | undefined): {
  distance: RawBuilder<number | null>
  within: RawBuilder<unknown> | null
} {
  if (!near) return { distance: sql<number | null>`null::float8`, within: null }
  const distance = sql<number>`sqrt(power(sy.x - ${near.x}, 2) + power(sy.y - ${near.y}, 2) + power(sy.z - ${near.z}, 2))`
  const r = near.maxDistance
  return {
    distance,
    within: sql`sy.x between ${near.x - r} and ${near.x + r} and sy.y between ${near.y - r} and ${near.y + r}
      and sy.z between ${near.z - r} and ${near.z + r} and ${distance} <= ${r}`,
  }
}

/** A distance in light years to two decimals, or null. */
export function roundDistance(distance: number | null): number | null {
  return distance === null ? null : Math.round(distance * 100) / 100
}

/** A station as a list of reports shows it: the report's time and snapshot, with names. */
export interface ReportedStation {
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

/** How a list of reported stations is ordered. */
export type ReportSort = 'distance' | 'updated' | 'arrival'

/**
 * A page of the stations whose report in `table` matches the filter and the extra conditions:
 * nearest first (with a system to search near), else newest report first, or nearest the
 * arrival star. `columns` adds one column, `extra`, to each row.
 */
export async function findReportedStations(
  table: RawBuilder<unknown>,
  extra: RawBuilder<unknown>[],
  filter: SnapshotFilter,
  options: { near?: Nearby | undefined; sort: ReportSort; page: number; limit: number; columns?: RawBuilder<unknown> },
): Promise<{ total: number; listings: (ReportedStation & { extra?: unknown })[] }> {
  const where = [...conditions(filter), ...extra]
  const { distance, within } = nearness(options.near)
  if (within) where.push(within)
  const order = {
    distance: options.near ? sql`${distance} asc` : sql`m.updated_at desc`,
    updated: sql`m.updated_at desc`,
    arrival: sql`st.distance_from_star asc nulls last`,
  }[options.sort]
  const result = await sql<ReportedStation & { extra?: unknown; total: string }>`
    select m.market_id, st._id as station_id, st.name as station_name, st.type as station_type,
      st.economy as station_economy, st.distance_from_star, sy._id as system_id, sy.name as system_name,
      ${distance} as distance, m.updated_at, m.controlling_minor_faction_id as owner_id, f.name as owner_name,
      m.owner_active_states, ${SECURITY_LEVEL} as security_level, m.system_government as government,
      m.system_population as population, ${ORIGIN} as origin, count(*) over () as total
      ${options.columns ? sql`, ${options.columns} as extra` : sql``}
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
