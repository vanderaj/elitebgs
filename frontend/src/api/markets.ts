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

import { api, type Schemas } from './client'
import type { RequestOptions } from './entities'
import type { paths } from './schema'

export type Commodity = Schemas['Commodity']
export type MarketStats = Schemas['MarketStats']
export type MarketGroup = MarketStats['groups'][number]
export type MarketListing = Schemas['MarketListing']
export type Quartiles = Schemas['Quartiles']
export type MarketStatsQuery = NonNullable<paths['/ebgs/v6/markets/stats']['get']['parameters']['query']>
export type MarketListQuery = NonNullable<paths['/ebgs/v6/markets']['get']['parameters']['query']>
export type BlackMarket = Schemas['BlackMarket']
export type BlackMarketPage = Schemas['BlackMarketPage']
export type StationMarket = Schemas['StationMarket']
export type StationCommodity = StationMarket['commodities'][number]
export type BlackMarketQuery = NonNullable<paths['/ebgs/v6/markets/black-markets']['get']['parameters']['query']>

/** A request the API turned down as wrong (400), with its reason, which the page shows. */
export class MarketQueryError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MarketQueryError'
  }
}

export function refused(what: string, status: number, error: unknown): Error {
  const message = (error as { message?: unknown } | undefined)?.message
  if (status === 400 && typeof message === 'string') return new MarketQueryError(message)
  return new Error(`${what}: ${String(status)}`)
}

// Every commodity markets trade, with its category
export async function fetchCommodities({ signal }: RequestOptions = {}): Promise<Commodity[]> {
  const { data, response } = await api.GET('/ebgs/v6/markets/commodities', { signal: signal ?? null })
  if (!data) throw new Error(`commodities: ${String(response.status)}`)
  return data
}

// A commodity's price and quantity quartiles over groups of markets
export async function fetchMarketStats(query: MarketStatsQuery, { signal }: RequestOptions = {}): Promise<MarketStats> {
  const { data, error, response } = await api.GET('/ebgs/v6/markets/stats', {
    params: { query },
    signal: signal ?? null,
  })
  if (!data) throw refused('market stats', response.status, error)
  return data
}

// One page of the stations that buy or sell a commodity
export async function fetchMarkets(query: MarketListQuery, { signal }: RequestOptions = {}) {
  const { data, error, response } = await api.GET('/ebgs/v6/markets', { params: { query }, signal: signal ?? null })
  if (!data) throw refused('markets', response.status, error)
  return data
}

// One page of the stations with a black market
export async function fetchBlackMarkets(query: BlackMarketQuery, { signal }: RequestOptions = {}) {
  const { data, error, response } = await api.GET('/ebgs/v6/markets/black-markets', {
    params: { query },
    signal: signal ?? null,
  })
  if (!data) throw refused('black markets', response.status, error)
  return data
}

// One station's latest market, or null when none was reported in the last 30 days
export async function fetchStationMarket(id: string, { signal }: RequestOptions = {}): Promise<StationMarket | null> {
  const { data, response } = await api.GET('/ebgs/v6/markets/station', {
    params: { query: { id } },
    signal: signal ?? null,
  })
  if (response.status === 404) return null
  if (!data) throw new Error(`station market: ${String(response.status)}`)
  return data
}
