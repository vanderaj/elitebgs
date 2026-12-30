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

// GET /outfitting, /outfitting/stats, /outfitting/modules, /outfitting/station and the same
// four under /shipyards: which stations sell a module or ship (or several at once), as of each
// station's latest report.

import { BadRequestError, NotFoundError } from '@elitebgs/service'

import { toId, type StationId } from '@elitebgs/db'

import {
  findModules,
  findShips,
  findStockStations,
  listModules as allModules,
  listShips as allShips,
  stationStock,
  stockStats,
  type Module,
  type Ship,
  type StockKind,
  type StockListing,
  type StockSort,
} from '../data/outfitting.ts'
import type { SnapshotGroup } from '../data/snapshots.ts'
import { type ApiDoc, type ApiPage, pageNumber, pageOf } from '../data/pg.ts'

import { type ApiQuery, lowerList, pageLimit, pageOf as requestedPage } from './query.ts'
import { moduleDisplayName } from './module_names.ts'
import { filterOf, maxAgeOf, nearOf } from './snapshot_query.ts'

function moduleDoc(module: Module): ApiDoc {
  const doc: ApiDoc = { symbol: module.symbol, name: moduleDisplayName(module) }
  if (module.name !== null) doc.group = module.name
  for (const key of ['category', 'mount', 'guidance', 'ship', 'size', 'rating'] as const) {
    if (module[key] !== null) doc[key] = module[key]
  }
  return doc
}

function shipDoc(ship: Ship): ApiDoc {
  return { symbol: ship.symbol, name: ship.name ?? ship.symbol }
}

/** Every module, by category, then name, size and rating. */
export async function listModules(): Promise<ApiDoc[]> {
  return (await allModules()).map((module) => moduleDoc(module))
}

/** Every ship, by name. */
export async function listShips(): Promise<ApiDoc[]> {
  return (await allShips()).map((ship) => shipDoc(ship))
}

/** What a request asks about, by kind: its ids and documents. Unknown symbols are a BadRequestError. */
async function itemsOf(kind: StockKind, q: ApiQuery): Promise<{ ids: number[]; docs: ApiDoc[] }> {
  const param = kind === 'outfitting' ? 'module' : 'ship'
  const symbols = [...new Set(lowerList(q[param]) ?? [])]
  if (symbols.length === 0) throw new BadRequestError(`Add ${param}: its symbol, up to 10 times`)
  const found = kind === 'outfitting' ? await findModules(symbols) : await findShips(symbols)
  const known = new Map<string, Module | Ship>(found.map((item) => [item.symbol, item]))
  const unknown = symbols.filter((symbol) => !known.has(symbol))
  if (unknown.length > 0) {
    const list = kind === 'outfitting' ? '/outfitting/modules' : '/shipyards/ships'
    throw new BadRequestError(`Unknown ${param} ${unknown.join(', ')}: GET /api/ebgs/v6${list} lists them`)
  }
  const items = symbols.flatMap((symbol) => known.get(symbol) ?? [])
  return {
    ids: items.map((item) => item.id),
    docs: items.map((item) => (kind === 'outfitting' ? moduleDoc(item as Module) : shipDoc(item))),
  }
}

function itemsKey(kind: StockKind): 'modules' | 'ships' {
  return kind === 'outfitting' ? 'modules' : 'ships'
}

/** For each group of stations, how many have reported and how many sell everything asked about. */
export async function getStockStats(kind: StockKind, q: ApiQuery): Promise<ApiDoc> {
  const { ids, docs } = await itemsOf(kind, q)
  const groupBy = (q.groupBy ?? 'none') as SnapshotGroup
  const { stations, groups } = await stockStats(kind, ids, groupBy, filterOf(q))
  return { [itemsKey(kind)]: docs, groupBy, maxAge: maxAgeOf(q), stations, groups }
}

function listingDoc(listing: StockListing): ApiDoc {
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

/** A page of the stations selling everything asked about: nearest first near a system, else newest. */
export async function listStockStations(kind: StockKind, q: ApiQuery): Promise<ApiPage & ApiDoc> {
  const { ids, docs } = await itemsOf(kind, q)
  const filter = filterOf(q)
  const near = await nearOf(q)
  const page = pageNumber(requestedPage(q))
  const limit = pageLimit(q, { heavy: false })
  const sort = (q.sort ?? (near ? 'distance' : 'updated')) as StockSort
  const { total, listings } = await findStockStations(kind, ids, filter, { near, sort, page, limit })
  return {
    [itemsKey(kind)]: docs,
    ...pageOf(
      listings.map((listing) => listingDoc(listing)),
      total,
      page,
      limit,
    ),
  }
}

/** What one station sells as of its latest report; NotFoundError when it has none. */
export async function getStationStock(kind: StockKind, q: ApiQuery): Promise<ApiDoc> {
  if (!q.id) throw new BadRequestError('Add id: the station’s id')
  const stationId = toId<StationId>(q.id)
  const stock = stationId ? await stationStock(kind, stationId) : null
  if (!stationId || !stock) {
    throw new NotFoundError(`No ${kind === 'outfitting' ? 'outfitting' : 'shipyard'} reported for that station`)
  }
  const catalogue = kind === 'outfitting' ? await allModules() : await allShips()
  const sold = new Set(stock.ids)
  return {
    station: { _id: stationId, name: stock.station_name },
    market_id: stock.market_id,
    updated_at: stock.updated_at,
    [itemsKey(kind)]: catalogue
      .filter((item) => sold.has(item.id))
      .map((item) => (kind === 'outfitting' ? moduleDoc(item as Module) : shipDoc(item))),
  }
}
