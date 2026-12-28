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

// Station queries for the public API.

import { sql, type Expression, type ExpressionBuilder, type SqlBool } from 'kysely'

import type { Database, FactionId, StationId, SystemId } from '@elitebgs/db'

import { db } from '../db.ts'
import {
  type ApiDoc,
  type ApiPage,
  type HistoryWindow,
  groupBy,
  matchNothing,
  PAGE_SIZE,
  pageNumber,
  pageOf,
  servicesOf,
  containing,
  startsWith,
  toDoc,
  validIds,
} from './pg.ts'

/** Lists match any of their values; names and symbols lowercase. Undefined means no filter. */
export interface StationFilter {
  ids?: string[] | undefined
  names?: string[] | undefined
  nameBeginsWith?: string | undefined
  /** lower case; combines with the other name filters */
  nameContains?: string | undefined
  types?: string[] | undefined
  /** system names */
  systems?: string[] | undefined
  systemIds?: string[] | undefined
  economies?: string[] | undefined
  allegiances?: string[] | undefined
  governments?: string[] | undefined
  states?: string[] | undefined
  /** controlling faction names (lower case) */
  factionNames?: string[] | undefined
  factionIds?: string[] | undefined
}

function conditions(filter: StationFilter) {
  return (eb: ExpressionBuilder<Database, 'stations'>) => {
    const and: Expression<SqlBool>[] = []
    if (filter.ids) {
      const ids = validIds<StationId>(filter.ids)
      and.push(ids.length > 0 ? eb('_id', 'in', ids) : matchNothing)
    }
    // A prefix replaces the exact names (as it always has)
    if (filter.nameBeginsWith !== undefined) and.push(eb('name_lower', 'like', startsWith(filter.nameBeginsWith)))
    else if (filter.names) and.push(eb('name_lower', 'in', filter.names))
    if (filter.nameContains !== undefined) and.push(eb('name_lower', 'like', containing(filter.nameContains)))
    if (filter.types) and.push(eb('type', 'in', filter.types))
    if (filter.systems) and.push(eb('system_lower', 'in', filter.systems))
    if (filter.systemIds) {
      const ids = validIds<SystemId>(filter.systemIds)
      and.push(ids.length > 0 ? eb('system_id', 'in', ids) : matchNothing)
    }
    if (filter.economies) and.push(eb('economy', 'in', filter.economies))
    if (filter.allegiances) and.push(eb('allegiance', 'in', filter.allegiances))
    if (filter.governments) and.push(eb('government', 'in', filter.governments))
    if (filter.states) and.push(eb('state', 'in', filter.states))
    // The controlling faction: by id, which takes the place of names when both are given
    if (filter.factionIds) {
      const ids = validIds<FactionId>(filter.factionIds)
      and.push(ids.length > 0 ? eb('controlling_minor_faction_id', 'in', ids) : matchNothing)
    } else if (filter.factionNames) and.push(eb('controlling_minor_faction', 'in', filter.factionNames))
    return eb.and(and)
  }
}

/** Station history for these stations, as the API returns it (without station_id), by station. */
async function stationHistory(stationIds: StationId[], history: HistoryWindow): Promise<Map<string, ApiDoc[]>> {
  const numbered = db
    .selectFrom('station_history')
    .selectAll()
    .select(
      'count' in history
        ? // newest first, so count returns the latest entries
          sql<number>`row_number() over (partition by station_id order by updated_at desc, _id desc)`.as('n')
        : // oldest first, _id breaking ties
          sql<number>`row_number() over (partition by station_id order by updated_at, _id)`.as('n'),
    )
    .where('station_id', 'in', stationIds)
  let query = db.selectFrom(
    ('count' in history
      ? numbered
      : numbered.where('updated_at', '>=', history.from).where('updated_at', '<=', history.to)
    ).as('h'),
  )
  if ('count' in history) query = query.where('h.n', '<=', history.count)
  const rows = await query.selectAll().orderBy('h.station_id').orderBy('h.n').execute()
  return new Map(
    [...groupBy(rows, (row) => row.station_id)].map(([id, list]) => [
      id,
      list.map((row) => ({ ...toDoc(row, { drop: ['station_id', 'n'] }), services: servicesOf(row.services) })),
    ]),
  )
}

/** The orders a page of stations can come in (`sort`); without one, by record id. */
export const STATION_SORTS = ['name', 'type', 'owner', 'distance'] as const
export type StationSort = (typeof STATION_SORTS)[number]

/** Station types by where they are: orbital, then planetary, then settlements. */
const ORBITAL = ['coriolis', 'orbis', 'ocellus', 'outpost', 'dodec', 'asteroidbase', 'bernal', 'megaship']
const PLANETARY = ['crateroutpost', 'craterport', 'surfacestation']
const SETTLEMENT = ['onfootsettlement']

/** 1 orbital, 2 planetary, 3 settlement, 4 a type not known yet (or none). */
function typeGroup(eb: ExpressionBuilder<Database, 'stations'>) {
  return eb
    .case()
    .when('type', 'in', ORBITAL)
    .then(1)
    .when('type', 'in', PLANETARY)
    .then(2)
    .when('type', 'in', SETTLEMENT)
    .then(3)
    .else(4)
    .end()
}

export interface StationPageOptions {
  history: HistoryWindow | null
  page: number | string
  /** results per page (PAGE_SIZE when absent) */
  limit?: number
  /** the order; by name within it, then record id. Missing values come last either way. */
  sort?: { by: StationSort; descending: boolean } | undefined
}

/** One page of stations, with their history when asked for. */
export async function findStationsPage(
  filter: StationFilter,
  { history, page: requestedPage, limit = PAGE_SIZE, sort }: StationPageOptions,
): Promise<ApiPage> {
  const page = pageNumber(requestedPage)
  const where = conditions(filter)
  const counted = await db
    .selectFrom('stations')
    .select((eb) => eb.fn.countAll<string>().as('total'))
    .where(where)
    .executeTakeFirst()
  let query = db.selectFrom('stations').selectAll().where(where)
  if (sort) {
    const direction = sort.descending ? 'desc' : 'asc'
    if (sort.by === 'type') query = query.orderBy(typeGroup, direction)
    else if (sort.by === 'owner')
      query = query.orderBy('controlling_minor_faction', (o) => (sort.descending ? o.desc() : o.asc()).nullsLast())
    else if (sort.by === 'distance')
      query = query.orderBy('distance_from_star', (o) => (sort.descending ? o.desc() : o.asc()).nullsLast())
    // Name breaks ties in every order, in the direction asked for when it is the order
    query = query.orderBy('name_lower', sort.by === 'name' ? direction : 'asc')
  }
  const stations = await query
    .orderBy('_id')
    .limit(limit)
    .offset((page - 1) * limit)
    .execute()
  const histories =
    history && stations.length > 0
      ? await stationHistory(
          stations.map((station) => station._id),
          history,
        )
      : null
  const docs = stations.map((station) => {
    const doc: ApiDoc = { ...toDoc(station), services: servicesOf(station.services) }
    if (histories) doc.history = histories.get(station._id) ?? []
    return doc
  })
  return pageOf(docs, Number(counted?.total ?? 0), page, limit)
}
