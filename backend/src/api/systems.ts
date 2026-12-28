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

// GET /systems: a query string in, a page of systems out. Routes and the chart generator
// both call this, so images show exactly what the API serves.

import { BadRequestError } from '@elitebgs/service'

import type { ApiPage } from '../data/pg.ts'
import { type SystemFilter, findSystemsPage } from '../data/systems.ts'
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

/** The reference-system filter, after checking the distances asked for. */
function referenceOf(q: ApiQuery): SystemFilter['reference'] {
  if (Number(q.referenceDistanceMin) && Number(q.referenceDistanceMin) !== 0) {
    if (Number(q.referenceDistance) > Number(q.referenceDistanceMin) + 10) {
      throw new BadRequestError('referenceDistance cannot be more than 10 LY of referenceDistanceMin')
    }
  } else if (Number(q.referenceDistance) > 30) {
    throw new BadRequestError(
      'referenceDistance cannot be more than 30 LY. Use referenceDistanceMin to calculate a shell',
    )
  }
  if (!q.referenceSystem && !q.referenceSystemId) return undefined
  const around = {
    distance: q.referenceDistance ? Number(q.referenceDistance) : 20,
    distanceMin: q.referenceDistanceMin ? Number(q.referenceDistanceMin) : 0,
    excludeInner: q.sphere !== 'true' && Boolean(q.referenceDistanceMin),
    sphere: q.sphere === 'true',
  }
  return q.referenceSystem
    ? { name: q.referenceSystem.toLowerCase(), ...around }
    : { id: q.referenceSystemId ?? '', ...around }
}

/** The systems matching `q`; throws BadRequestError for a query the API refuses. */
export async function listSystems(q: ApiQuery): Promise<ApiPage> {
  const filter: SystemFilter = {
    ids: optionalList(q.id),
    names: lowerList(q.name),
    nameBeginsWith: beginsWith(q),
    nameContains: q.contains?.toLowerCase(),
    allegiances: lowerList(q.allegiance),
    governments: lowerList(q.government),
    states: lowerList(q.state),
    primaryEconomies: lowerList(q.primaryEconomy),
    secondaryEconomies: lowerList(q.secondaryEconomy),
    securities: lowerList(q.security),
    factionNames: lowerList(q.faction),
    factionIds: optionalList(q.factionId),
    reference: referenceOf(q),
    activeStates: lowerList(q.activeState),
    pendingStates: lowerList(q.pendingState),
    recoveringStates: lowerList(q.recoveringState),
    influence:
      q.influenceGT || q.influenceLT
        ? {
            ...(q.influenceGT ? { gt: Number(q.influenceGT) } : {}),
            ...(q.influenceLT ? { lt: Number(q.influenceLT) } : {}),
          }
        : undefined,
    factionAllegiances: lowerList(q.factionAllegiance),
    factionGovernments: lowerList(q.factionGovernment),
  }
  const history = historyWindow(q)
  const minimal = q.minimal === 'true'
  if (history && minimal) {
    throw new BadRequestError('Minimal cannot work with History')
  }
  if (!hasFilter(filter)) {
    throw new BadRequestError('Add at least 1 query parameter to limit traffic')
  }
  // Only with a faction filter: it narrows which factions count, it isn't a filter itself
  filter.factionControl = q.factionControl === 'true'
  const factionDetails = q.factionDetails === 'true'
  const limit = pageLimit(q, { heavy: history !== null || factionDetails })
  return checkHistoryLimit(
    await findSystemsPage(filter, {
      history,
      factionHistory: q.factionHistory === 'true',
      factionDetails,
      minimal,
      page: pageOf(q),
      limit,
    }),
    ['history', 'faction_history'],
  )
}
