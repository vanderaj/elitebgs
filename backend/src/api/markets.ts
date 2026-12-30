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

import { toId, type StationId } from '@elitebgs/db'
import { BadRequestError, NotFoundError } from '@elitebgs/service'

import {
  findBlackMarkets,
  findCommodity,
  findMarketListings,
  galacticAveragePrice,
  listCommodities as findCommodities,
  marketStats,
  stationMarket,
  type BlackMarket,
  type Commodity,
  type MarketGroup,
  type MarketListing,
  type MarketSide,
  type MarketSort,
  type StationCommodity,
} from '../data/markets.ts'
import { type ApiDoc, type ApiPage, pageNumber, pageOf } from '../data/pg.ts'

import { type ApiQuery, pageLimit, pageOf as requestedPage } from './query.ts'
import type { ReportSort } from '../data/snapshots.ts'
import { filterOf, maxAgeOf, nearOf, numberOf, reportedStationDoc } from './snapshot_query.ts'

export { DEFAULT_MAX_AGE, DEFAULT_MAX_DISTANCE } from './snapshot_query.ts'

/** The commodity a request names; throws BadRequestError for one that isn't known. */
async function commodityOf(q: ApiQuery, param: 'commodity' | 'illegal' = 'commodity'): Promise<Commodity> {
  const text = q[param]
  if (!text) throw new BadRequestError(`Add ${param}: its name or symbol`)
  const commodity = await findCommodity(text)
  if (!commodity) {
    throw new BadRequestError(`Unknown commodity ${text}: GET /api/ebgs/v6/markets/commodities lists them`)
  }
  return commodity
}

function sideOf(q: ApiQuery): MarketSide {
  return q.side === 'supply' ? 'supply' : 'demand'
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
    maxAge: maxAgeOf(q),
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
  const near = await nearOf(q)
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

/**
 * A page of the stations with a black market (whose latest market report matches the filters),
 * nearest first near a system, else newest report first, each with the commodities its market
 * reported as illegal there. With `illegal`, only stations that report that commodity as
 * illegal, and the galactic average price markets list for it.
 */
export async function listBlackMarkets(q: ApiQuery): Promise<ApiPage & ApiDoc> {
  const illegal = q.illegal ? await commodityOf(q, 'illegal') : undefined
  const filter = filterOf(q)
  const near = await nearOf(q)
  const page = pageNumber(requestedPage(q))
  const limit = pageLimit(q, { heavy: false })
  const sort = (q.sort ?? (near ? 'distance' : 'updated')) as ReportSort
  const [{ total, listings }, averagePrice] = await Promise.all([
    findBlackMarkets(filter, { near, sort, page, limit, illegal: illegal?.symbol }),
    illegal ? galacticAveragePrice(illegal.id) : null,
  ])
  const names = new Map((await findCommodities()).map((c) => [c.symbol, c]))
  const blackMarketDoc = (listing: BlackMarket): ApiDoc => {
    const { prohibited, ...station } = listing
    const doc = reportedStationDoc(station)
    if (prohibited !== null) {
      doc.prohibited = prohibited.map((symbol) => {
        const known = names.get(symbol)
        return known ? commodityDoc(known) : { symbol, rare: false }
      })
    }
    return doc
  }
  return {
    ...(illegal ? { commodity: commodityDoc(illegal) } : {}),
    ...(averagePrice === null ? {} : { average_price: averagePrice }),
    ...pageOf(
      listings.map((listing) => blackMarketDoc(listing)),
      total,
      page,
      limit,
    ),
  }
}

function stationCommodityDoc(row: StationCommodity): ApiDoc {
  const doc: ApiDoc = {
    commodity: commodityDoc(row.commodity),
    buy_price: row.buy_price,
    sell_price: row.sell_price,
    stock: row.stock,
    demand: row.demand,
  }
  // 0 when the report didn't give one (data seeded from Spansh)
  if (row.mean_price > 0) doc.mean_price = row.mean_price
  if (row.stock_bracket !== null) doc.stock_bracket = row.stock_bracket
  if (row.demand_bracket !== null) doc.demand_bracket = row.demand_bracket
  if (row.status_flags !== null) doc.status_flags = row.status_flags
  return doc
}

/** One station's latest market, with the goods illegal there. */
export async function getStationMarket(q: ApiQuery): Promise<ApiDoc> {
  if (!q.id) throw new BadRequestError('Add id: the station’s id')
  const stationId = toId<StationId>(q.id)
  const market = stationId ? await stationMarket(stationId) : null
  if (!stationId || !market) throw new NotFoundError('No market reported for that station')
  const names = new Map((await findCommodities()).map((c) => [c.symbol, c]))
  return {
    station: { _id: stationId, name: market.station_name },
    market_id: market.market_id,
    updated_at: market.updated_at,
    commodities: market.commodities.map((row) => stationCommodityDoc(row)),
    prohibited: (market.prohibited ?? []).map((symbol) => {
      const known = names.get(symbol)
      return known ? commodityDoc(known) : { symbol, rare: false }
    }),
  }
}
