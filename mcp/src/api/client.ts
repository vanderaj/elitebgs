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

// The public API, typed from the OpenAPI spec (src/api/schema.d.ts is generated from
// openapi/dist/openapi.json with `npm run api:generate`, and CI checks it is fresh). Every tool
// reads through here: the MCP server sees only what the API shows, with the API's own checks.

import createClient from 'openapi-fetch'

import type { components, operations, paths } from './schema.d.ts'

export type Schemas = components['schemas']
export type Faction = Schemas['Faction']
export type FactionPresence = Schemas['FactionPresence']
export type System = Schemas['System']
export type Station = Schemas['Station']
export type Installation = Schemas['Installation']
export type Tick = Schemas['Tick']
export type InGameIds = Schemas['InGameIds']
export type ExpansionTargets = Schemas['ExpansionTargets']
export type BoomAcquisitions = Schemas['BoomAcquisitions']
export type BoomReinforcements = Schemas['BoomReinforcements']
export type Power = Schemas['Power']
export type Health = Schemas['Health']
export type MarketListing = Schemas['MarketListing']
export type MarketStats = Schemas['MarketStats']
export type Commodity = Schemas['Commodity']
export type Module = Schemas['Module']
export type Ship = Schemas['Ship']
export type StockListing = Schemas['StockListing']
export type BlackMarket = Schemas['BlackMarket']

// An operation's query parameters; tools may leave any of them undefined, and those are dropped
type Query<TOperation extends keyof operations> = {
  [K in keyof NonNullable<operations[TOperation]['parameters']['query']>]?:
    NonNullable<operations[TOperation]['parameters']['query']>[K] | undefined
}

function defined<T extends object>(query: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(query).filter(([, value]) => value !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>
  }
}

/** The records of an API page (the generated page types leave their element type unknown). */
export function docsOf<T>(page: { docs?: unknown }): T[] {
  return (page.docs as T[] | undefined) ?? []
}

/** An answer from the API other than 200: the status, and the API's own message when it gave one. */
export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export interface ApiOptions {
  /** The backend's address; the API is under /api */
  baseUrl: string
  /** The MCP client's IP, passed on in X-Forwarded-For so the API's per-IP limit applies to it */
  clientIp?: string | undefined
  /** How long to wait for an answer (default 15 s) */
  timeoutMs?: number
  /** For tests */
  fetch?: typeof globalThis.fetch
}

// openapi-fetch's answer: data on success, otherwise the error body and the response
interface Answer<T> {
  data?: T
  error?: unknown
  response: Response
}

function unwrap<T>({ data, error, response }: Answer<T>): T {
  if (response.ok && data !== undefined) return data
  const message =
    typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string'
      ? error.message
      : `The Elite BGS API answered ${String(response.status)}`
  throw new ApiError(response.status, message)
}

/** The API's read operations used by the tools, one function each, typed from the spec. */
export function createApi({ baseUrl, clientIp, timeoutMs = 15_000, fetch = globalThis.fetch }: ApiOptions) {
  const client = createClient<paths>({
    baseUrl: `${baseUrl}/api`,
    headers: clientIp ? { 'X-Forwarded-For': clientIp } : {},
    fetch: (request) => fetch(request, { signal: AbortSignal.timeout(timeoutMs) }),
    // Repeated parameters (name=a&name=b), as the spec describes them
    querySerializer: { array: { style: 'form', explode: true } },
  })
  return {
    async listFactions(query: Query<'listFactions'>) {
      return unwrap(await client.GET('/ebgs/v6/factions', { params: { query: defined(query) } }))
    },
    async listSystems(query: Query<'listSystems'>) {
      return unwrap(await client.GET('/ebgs/v6/systems', { params: { query: defined(query) } }))
    },
    async listStations(query: Query<'listStations'>) {
      return unwrap(await client.GET('/ebgs/v6/stations', { params: { query: defined(query) } }))
    },
    async listInstallations(query: Query<'listInstallations'>) {
      return unwrap(await client.GET('/ebgs/v6/installations', { params: { query: defined(query) } }))
    },
    async listTicks(query: Query<'listTicks'>) {
      return unwrap(await client.GET('/ebgs/v6/ticks', { params: { query: defined(query) } }))
    },
    async listExpansionTargets(query: Query<'listExpansionTargets'>) {
      return unwrap(await client.GET('/ebgs/v6/expansion-targets', { params: { query: defined(query) } }))
    },
    async listBoomAcquisitions(query: { power: Power }) {
      return unwrap(await client.GET('/ebgs/v6/powerplay/boom-acquisitions', { params: { query } }))
    },
    async listBoomReinforcements(query: { power: Power }) {
      return unwrap(await client.GET('/ebgs/v6/powerplay/boom-reinforcements', { params: { query } }))
    },
    async listMarkets(query: Query<'listMarkets'> & { commodity: string }) {
      return unwrap(
        await client.GET('/ebgs/v6/markets', { params: { query: { ...defined(query), commodity: query.commodity } } }),
      )
    },
    async getMarketStats(query: Query<'getMarketStats'> & { commodity: string }) {
      return unwrap(
        await client.GET('/ebgs/v6/markets/stats', {
          params: { query: { ...defined(query), commodity: query.commodity } },
        }),
      )
    },
    async listBlackMarkets(query: Query<'listBlackMarkets'>) {
      return unwrap(await client.GET('/ebgs/v6/markets/black-markets', { params: { query: defined(query) } }))
    },
    async listCommodities() {
      return unwrap(await client.GET('/ebgs/v6/markets/commodities'))
    },
    async listOutfitting(query: Query<'listOutfitting'> & { module: string[] }) {
      return unwrap(
        await client.GET('/ebgs/v6/outfitting', { params: { query: { ...defined(query), module: query.module } } }),
      )
    },
    async getOutfittingStats(query: Query<'getOutfittingStats'> & { module: string[] }) {
      return unwrap(
        await client.GET('/ebgs/v6/outfitting/stats', {
          params: { query: { ...defined(query), module: query.module } },
        }),
      )
    },
    async listModules() {
      return unwrap(await client.GET('/ebgs/v6/outfitting/modules'))
    },
    async getStationMarket(id: string) {
      return unwrap(await client.GET('/ebgs/v6/markets/station', { params: { query: { id } } }))
    },
    async getStationOutfitting(id: string) {
      return unwrap(await client.GET('/ebgs/v6/outfitting/station', { params: { query: { id } } }))
    },
    async listShipyards(query: Query<'listShipyards'> & { ship: string[] }) {
      return unwrap(
        await client.GET('/ebgs/v6/shipyards', { params: { query: { ...defined(query), ship: query.ship } } }),
      )
    },
    async getShipyardStats(query: Query<'getShipyardStats'> & { ship: string[] }) {
      return unwrap(
        await client.GET('/ebgs/v6/shipyards/stats', { params: { query: { ...defined(query), ship: query.ship } } }),
      )
    },
    async listShips() {
      return unwrap(await client.GET('/ebgs/v6/shipyards/ships'))
    },
    async getStationShipyard(id: string) {
      return unwrap(await client.GET('/ebgs/v6/shipyards/station', { params: { query: { id } } }))
    },
    async getHealth() {
      return unwrap(await client.GET('/ebgs/v6/health'))
    },
    async getInGameIds() {
      return unwrap(await client.GET('/ingameids/all'))
    },
  }
}

export type Api = ReturnType<typeof createApi>
