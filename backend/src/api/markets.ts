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

// GET /markets, /markets/stats and /markets/commodities: station markets (the latest each
// station has sent), for one commodity at a time.

import { BadRequestError } from '@elitebgs/service'

import {
  findCommodity,
  findMarketListings,
  listCommodities as findCommodities,
  marketStats,
  systemPosition,
  type Commodity,
  type MarketFilter,
  type MarketGroup,
  type MarketListing,
  type MarketSide,
  type MarketSort,
  type Nearby,
  type SecurityLevel,
} from '../data/markets.ts'
import { type ApiDoc, type ApiPage, pageNumber, pageOf } from '../data/pg.ts'

import { type ApiQuery, lowerList, pageLimit, pageOf as requestedPage } from './query.ts'

const DAY = 24 * 60 * 60 * 1000
/** How old a market may be, in days, unless the request says otherwise */
export const DEFAULT_MAX_AGE = 7
/** How far from nearSystem to look, in light years, unless the request says otherwise */
export const DEFAULT_MAX_DISTANCE = 50

/** The commodity a request names; throws BadRequestError for one that isn't known. */
async function commodityOf(q: ApiQuery): Promise<Commodity> {
  if (!q.commodity) throw new BadRequestError('Add commodity: its name or symbol')
  const commodity = await findCommodity(q.commodity)
  if (!commodity) {
    throw new BadRequestError(`Unknown commodity ${q.commodity}: GET /api/ebgs/v6/markets/commodities lists them`)
  }
  return commodity
}

function sideOf(q: ApiQuery): MarketSide {
  return q.side === 'supply' ? 'supply' : 'demand'
}

function numberOf(value: string | undefined): number | undefined {
  return value === undefined || value === '' ? undefined : Number(value)
}

/** The filters a request gives (the validator has checked each one's form). */
function filterOf(q: ApiQuery): MarketFilter {
  const maxAge = numberOf(q.maxAge) ?? DEFAULT_MAX_AGE
  const economies = lowerList(q.economy)
  const minStrength = numberOf(q.minStrength)
  if (minStrength !== undefined && economies?.length !== 1) {
    throw new BadRequestError('minStrength needs exactly one economy')
  }
  const origin = q.origin === 'colonised' || q.origin === 'original' ? q.origin : undefined
  return {
    since: new Date(Date.now() - maxAge * DAY),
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

function commodityDoc(commodity: Commodity): ApiDoc {
  const doc: ApiDoc = { symbol: commodity.symbol, rare: commodity.rare }
  if (commodity.name !== null) doc.name = commodity.name
  if (commodity.category !== null) doc.category = commodity.category
  return doc
}

/** Every commodity the markets know, by category then name. */
export async function listCommodities(): Promise<ApiDoc[]> {
  return (await findCommodities()).map((commodity) => commodityDoc(commodity))
}

/** Statistics of one commodity's prices and quantities over the markets a request asks about. */
export async function getMarketStats(q: ApiQuery): Promise<ApiDoc> {
  const commodity = await commodityOf(q)
  const side = sideOf(q)
  const groupBy = (q.groupBy ?? 'none') as MarketGroup
  const filter = filterOf(q)
  const { markets, groups } = await marketStats(commodity.id, side, groupBy, filter)
  return {
    commodity: commodityDoc(commodity),
    side,
    groupBy,
    maxAge: numberOf(q.maxAge) ?? DEFAULT_MAX_AGE,
    markets,
    groups: groups.map((group) => {
      const doc: ApiDoc = { value: group.value, markets: group.markets, trading: group.trading }
      if (group.price) doc.price = group.price
      if (group.quantity) doc.quantity = group.quantity
      return doc
    }),
  }
}

function listingDoc(listing: MarketListing): ApiDoc {
  const doc: ApiDoc = {
    market_id: listing.market_id,
    station: {
      _id: listing.station_id,
      name: listing.station_name,
      ...(listing.station_type === null ? {} : { type: listing.station_type }),
      ...(listing.station_economy === null ? {} : { economy: listing.station_economy }),
    },
    price: listing.price,
    quantity: listing.quantity,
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
  if (listing.bracket !== null) doc.bracket = listing.bracket
  if (listing.status_flags !== null) doc.status_flags = listing.status_flags
  if (listing.government !== null) doc.government = listing.government
  if (listing.population !== null) doc.population = Number(listing.population)
  return doc
}

/** A page of the markets trading one commodity on one side, best price first unless sorted otherwise. */
export async function listMarkets(q: ApiQuery): Promise<ApiPage & { commodity: ApiDoc; side: MarketSide }> {
  const commodity = await commodityOf(q)
  const side = sideOf(q)
  const filter = filterOf(q)
  let near: Nearby | undefined
  if (q.nearSystem) {
    const position = await systemPosition(q.nearSystem)
    if (!position) throw new BadRequestError(`Unknown system ${q.nearSystem}`)
    near = { ...position, maxDistance: numberOf(q.maxDistance) ?? DEFAULT_MAX_DISTANCE }
  } else if (q.maxDistance !== undefined || q.sort === 'distance') {
    throw new BadRequestError('maxDistance and sort=distance need nearSystem')
  }
  const page = pageNumber(requestedPage(q))
  const limit = pageLimit(q, { heavy: false })
  const { total, listings } = await findMarketListings(commodity.id, side, filter, {
    near,
    minQuantity: numberOf(q.minQuantity),
    sort: (q.sort ?? 'price') as MarketSort,
    page,
    limit,
  })
  return {
    commodity: commodityDoc(commodity),
    side,
    ...pageOf(
      listings.map((listing) => listingDoc(listing)),
      total,
      page,
      limit,
    ),
  }
}
