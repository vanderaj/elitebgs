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

// GET /factions: a query string in, a page of factions out. Routes and the chart generator
// both call this, so images show exactly what the API serves.

import { BadRequestError } from '@elitebgs/service'

import { findFactionsPage } from '../data/factions.ts'
import type { ApiPage } from '../data/pg.ts'
import { checkHistoryLimit } from '../modules/utilities/history_limit.ts'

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

/** The factions matching `q`; throws BadRequestError for a query the API refuses. */
export async function listFactions(q: ApiQuery): Promise<ApiPage> {
  const filter = {
    ids: optionalList(q.id),
    names: lowerList(q.name),
    nameBeginsWith: beginsWith(q),
    nameContains: q.contains?.toLowerCase(),
    allegiances: lowerList(q.allegiance),
    governments: lowerList(q.government),
    systems: lowerList(q.system),
    systemIds: optionalList(q.systemId),
    activeStates: lowerList(q.activeState),
    pendingStates: lowerList(q.pendingState),
    recoveringStates: lowerList(q.recoveringState),
    influenceGT: q.influenceGT ? Number(q.influenceGT) : undefined,
    influenceLT: q.influenceLT ? Number(q.influenceLT) : undefined,
  }
  const history = historyWindow(q)
  const minimal = q.minimal === 'true'
  if (history && minimal) {
    throw new BadRequestError('Minimal cannot work with History')
  }
  if (!hasFilter(filter)) {
    throw new BadRequestError('Add at least 1 query parameter to limit traffic')
  }
  // filterSystemInHistory: only the history of the systems asked for
  let historySystems: { names: string[] } | { ids: string[] } | null = null
  if (q.filterSystemInHistory === 'true') {
    const names = lowerList(q.system)
    const ids = optionalList(q.systemId)
    if (names) historySystems = { names }
    else if (ids) historySystems = { ids }
  }
  const systemDetails = q.systemDetails === 'true'
  const limit = pageLimit(q, { heavy: history !== null || systemDetails })
  return checkHistoryLimit(
    await findFactionsPage(filter, {
      history,
      historySystems,
      systemDetails,
      minimal,
      page: pageOf(q),
      limit,
    }),
    ['history'],
  )
}
