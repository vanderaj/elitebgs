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

// GET /stations: a query string in, a page of stations out.

import { BadRequestError } from '@elitebgs/service'

import type { ApiPage } from '../data/pg.ts'
import { findStationsPage, STATION_SORTS, type StationSort } from '../data/stations.ts'

import {
  type ApiQuery,
  beginsWith,
  hasFilter,
  historyWindow,
  lowerList,
  optionalList,
  pageLimit,
  pageOf,
} from './query.ts'

function isStationSort(value: string | undefined): value is StationSort {
  return (STATION_SORTS as readonly (string | undefined)[]).includes(value)
}

/** The stations matching `q`; throws BadRequestError for a query the API refuses. */
export async function listStations(q: ApiQuery): Promise<ApiPage> {
  const filter = {
    ids: optionalList(q.id),
    names: lowerList(q.name),
    nameBeginsWith: beginsWith(q),
    nameContains: q.contains?.toLowerCase(),
    types: lowerList(q.type),
    systems: lowerList(q.system),
    systemIds: optionalList(q.systemId),
    economies: lowerList(q.economy),
    allegiances: lowerList(q.allegiance),
    governments: lowerList(q.government),
    states: lowerList(q.state),
    factionNames: lowerList(q.faction),
    factionIds: optionalList(q.factionId),
  }
  if (!hasFilter(filter)) {
    throw new BadRequestError('Add at least 1 query parameter to limit traffic')
  }
  const history = historyWindow(q)
  // The validator has checked sort and order against their lists
  const sort = isStationSort(q.sort) ? { by: q.sort, descending: q.order === 'desc' } : undefined
  return findStationsPage(filter, {
    history,
    page: pageOf(q),
    limit: pageLimit(q, { heavy: history !== null }),
    sort,
  })
}
