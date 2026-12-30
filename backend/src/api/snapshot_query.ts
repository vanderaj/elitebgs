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

// The query parameters markets, outfitting and shipyards share: how old a report may be, the
// filters on the station's situation when it was seen, and a system to search near.

import { BadRequestError } from '@elitebgs/service'

import type { ApiDoc } from '../data/pg.ts'
import {
  systemPosition,
  type Nearby,
  type ReportedStation,
  type SecurityLevel,
  type SnapshotFilter,
} from '../data/snapshots.ts'

import { type ApiQuery, lowerList } from './query.ts'

const DAY = 24 * 60 * 60 * 1000
/** How old a report may be, in days, unless the request says otherwise */
export const DEFAULT_MAX_AGE = 7
/** How far from nearSystem to look, in light years, unless the request says otherwise */
export const DEFAULT_MAX_DISTANCE = 50

export function numberOf(value: string | undefined): number | undefined {
  return value === undefined || value === '' ? undefined : Number(value)
}

/** The days a report may be old, as asked for. */
export function maxAgeOf(q: ApiQuery): number {
  return numberOf(q.maxAge) ?? DEFAULT_MAX_AGE
}

/** The filters a request gives (the validator has checked each one's form). */
export function filterOf(q: ApiQuery): SnapshotFilter {
  const economies = lowerList(q.economy)
  const minStrength = numberOf(q.minStrength)
  if (minStrength !== undefined && economies?.length !== 1) {
    throw new BadRequestError('minStrength needs exactly one economy')
  }
  const origin = q.origin === 'colonised' || q.origin === 'original' ? q.origin : undefined
  return {
    since: new Date(Date.now() - maxAgeOf(q) * DAY),
    economies,
    minStrength,
    states: lowerList(q.state),
    governments: lowerList(q.government),
    securities: lowerList(q.security) as SecurityLevel[] | undefined,
    stationTypes: lowerList(q.stationType),
    origin,
    minPopulation: numberOf(q.minPopulation),
    maxPopulation: numberOf(q.maxPopulation),
  }
}

/**
 * Where to search near, from nearSystem and maxDistance; undefined without nearSystem. An unknown
 * system, or maxDistance or sort=distance without one, is a BadRequestError.
 */
export async function nearOf(q: ApiQuery): Promise<Nearby | undefined> {
  if (q.nearSystem) {
    const position = await systemPosition(q.nearSystem)
    if (!position) throw new BadRequestError(`Unknown system ${q.nearSystem}`)
    return { ...position, maxDistance: numberOf(q.maxDistance) ?? DEFAULT_MAX_DISTANCE }
  }
  if (q.maxDistance !== undefined || q.sort === 'distance') {
    throw new BadRequestError('maxDistance and sort=distance need nearSystem')
  }
  return undefined
}

/** A reported station as the API sends it, leaving out what is unknown. */
export function reportedStationDoc(listing: ReportedStation): ApiDoc {
  const doc: ApiDoc = {
    market_id: listing.market_id,
    station: {
      _id: listing.station_id,
      name: listing.station_name,
      ...(listing.station_type === null ? {} : { type: listing.station_type }),
      ...(listing.station_economy === null ? {} : { economy: listing.station_economy }),
      ...(listing.distance_from_star === null ? {} : { distance_from_star: listing.distance_from_star }),
    },
    updated_at: listing.updated_at,
    owner_active_states: listing.owner_active_states,
    security_level: listing.security_level,
    origin: listing.origin,
  }
  if (listing.system_id !== null && listing.system_name !== null) {
    doc.system = { _id: listing.system_id, name: listing.system_name }
  }
  if (listing.owner_id !== null && listing.owner_name !== null) {
    doc.owner = { _id: listing.owner_id, name: listing.owner_name }
  }
  if (listing.distance !== null) doc.distance = listing.distance
  if (listing.government !== null) doc.government = listing.government
  if (listing.population !== null) doc.population = Number(listing.population)
  return doc
}
