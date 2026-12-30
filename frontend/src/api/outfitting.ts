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
import { refused } from './markets'
import type { paths } from './schema'

export type Module = Schemas['Module']
export type Ship = Schemas['Ship']
export type StockListing = Schemas['StockListing']
export type StockStats = Schemas['OutfittingStats'] | Schemas['ShipyardStats']
export type StockGroup = Schemas['OutfittingStats']['groups'][number]
export type StationOutfitting = Schemas['StationOutfitting']
export type StationShipyard = Schemas['StationShipyard']
export type OutfittingStatsQuery = NonNullable<paths['/ebgs/v6/outfitting/stats']['get']['parameters']['query']>
export type ShipyardStatsQuery = NonNullable<paths['/ebgs/v6/shipyards/stats']['get']['parameters']['query']>
export type OutfittingListQuery = NonNullable<paths['/ebgs/v6/outfitting']['get']['parameters']['query']>
export type ShipyardListQuery = NonNullable<paths['/ebgs/v6/shipyards']['get']['parameters']['query']>

// Every module outfitting can sell, by category, then name, class and rating
export async function fetchModules({ signal }: RequestOptions = {}): Promise<Module[]> {
  const { data, response } = await api.GET('/ebgs/v6/outfitting/modules', { signal: signal ?? null })
  if (!data) throw new Error(`modules: ${String(response.status)}`)
  return data
}

// Every ship shipyards can sell, by name
export async function fetchShips({ signal }: RequestOptions = {}): Promise<Ship[]> {
  const { data, response } = await api.GET('/ebgs/v6/shipyards/ships', { signal: signal ?? null })
  if (!data) throw new Error(`ships: ${String(response.status)}`)
  return data
}

// How many stations in each group sell every module asked about
export async function fetchOutfittingStats(query: OutfittingStatsQuery, { signal }: RequestOptions = {}) {
  const { data, error, response } = await api.GET('/ebgs/v6/outfitting/stats', {
    params: { query },
    signal: signal ?? null,
  })
  if (!data) throw refused('outfitting stats', response.status, error)
  return data
}

// How many stations in each group sell every ship asked about
export async function fetchShipyardStats(query: ShipyardStatsQuery, { signal }: RequestOptions = {}) {
  const { data, error, response } = await api.GET('/ebgs/v6/shipyards/stats', {
    params: { query },
    signal: signal ?? null,
  })
  if (!data) throw refused('shipyard stats', response.status, error)
  return data
}

// One page of the stations selling every module asked about
export async function fetchOutfitting(query: OutfittingListQuery, { signal }: RequestOptions = {}) {
  const { data, error, response } = await api.GET('/ebgs/v6/outfitting', { params: { query }, signal: signal ?? null })
  if (!data) throw refused('outfitting', response.status, error)
  return data
}

// One page of the stations selling every ship asked about
export async function fetchShipyards(query: ShipyardListQuery, { signal }: RequestOptions = {}) {
  const { data, error, response } = await api.GET('/ebgs/v6/shipyards', { params: { query }, signal: signal ?? null })
  if (!data) throw refused('shipyards', response.status, error)
  return data
}

// The modules one station sold when it last reported, or null when not in the last 30 days
export async function fetchStationOutfitting(
  id: string,
  { signal }: RequestOptions = {},
): Promise<StationOutfitting | null> {
  const { data, response } = await api.GET('/ebgs/v6/outfitting/station', {
    params: { query: { id } },
    signal: signal ?? null,
  })
  if (response.status === 404) return null
  if (!data) throw new Error(`station outfitting: ${String(response.status)}`)
  return data
}

// The ships one station sold when it last reported, or null when not in the last 30 days
export async function fetchStationShipyard(
  id: string,
  { signal }: RequestOptions = {},
): Promise<StationShipyard | null> {
  const { data, response } = await api.GET('/ebgs/v6/shipyards/station', {
    params: { query: { id } },
    signal: signal ?? null,
  })
  if (response.status === 404) return null
  if (!data) throw new Error(`station shipyard: ${String(response.status)}`)
  return data
}
