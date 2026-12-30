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

// Tools for station markets: statistics of a commodity's prices over groups of markets, the
// best places to sell or buy it, and the commodities themselves.

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { type BlackMarket, docsOf, type MarketListing } from '../api/client.ts'
import type { Names } from '../names.ts'
import { addTool, pageInput, paging, storedValues, type ToolContext } from './common.ts'

const SIDE = z
  .enum(['demand', 'supply'])
  .default('demand')
  .describe(
    '"demand": stations that buy the commodity (where to sell it), at the price they pay. "supply": stations that sell it (where to buy it), at the price they ask.',
  )

// Least policed first, as the API lists them
const SECURITY = ['Low', 'Medium', 'High', 'None'] as const

/** The filters the market, outfitting and shipyard tools take, in display names. */
export const filterInput = {
  max_age_days: z
    .number()
    .int()
    .min(1)
    .max(30)
    .default(7)
    .describe('Only stations reported in the last this many days.'),
  economy: z.array(z.string().max(50)).max(5).optional().describe('Station main economies, such as "Agriculture".'),
  min_strength: z
    .number()
    .min(0)
    .max(100)
    .optional()
    .describe(
      "With exactly one economy: its strength in the station's economy mix is at least this. Original stations report 1; colonised stations often 2 or more, and trade more.",
    ),
  state: z
    .array(z.string().max(50))
    .max(5)
    .optional()
    .describe('Active states of the station owner when the station was reported, such as "Boom"; "None" for no state.'),
  government: z
    .array(z.string().max(50))
    .max(5)
    .optional()
    .describe('System governments, such as "Democracy" (Criminal systems were Anarchy before Law & Disorder).'),
  security: z.array(z.enum(SECURITY)).max(4).optional().describe('System security levels.'),
  station_type: z.array(z.string().max(50)).max(5).optional().describe('Station types, such as "Coriolis Starport".'),
  origin: z
    .enum(['colonised', 'original'])
    .optional()
    .describe('"colonised": built by commanders through colonisation; "original": the rest.'),
  min_population: z.number().int().min(0).max(1e11).optional(),
  max_population: z.number().int().min(0).max(1e11).optional(),
}

export type FilterArgs = z.output<z.ZodObject<typeof filterInput>>

/** The filters as API query parameters. */
export function filterQuery(names: Names, args: FilterArgs) {
  return {
    maxAge: args.max_age_days,
    economy: storedValues(names, 'economy', args.economy, 'economy'),
    minStrength: args.min_strength,
    state: storedValues(names, 'state', args.state, 'state'),
    government: storedValues(names, 'government', args.government, 'government'),
    security: args.security?.map((s) => s.toLowerCase() as Lowercase<(typeof SECURITY)[number]>),
    stationType: storedValues(names, 'station', args.station_type, 'station type'),
    origin: args.origin,
    minPopulation: args.min_population,
    maxPopulation: args.max_population,
  }
}

export const GROUP_KINDS = {
  government: 'government',
  economy: 'economy',
  state: 'state',
  stationType: 'station',
} as const

function listing(names: Names, m: MarketListing) {
  return {
    station: m.station.name,
    station_type: names.label('station', m.station.type),
    economy: names.label('economy', m.station.economy),
    system: m.system?.name,
    distance_ly: m.distance,
    price: m.price,
    quantity: m.quantity,
    producer: m.status_flags?.includes('producer') ? true : undefined,
    consumer: m.status_flags?.includes('consumer') ? true : undefined,
    owner: m.owner?.name,
    owner_states: m.owner_active_states.map((s) => names.label('state', s.state) ?? s.state),
    security: m.security_level,
    government: names.label('government', m.government),
    population: m.population,
    origin: m.origin,
    reported_at: m.updated_at,
  }
}

/** What the stations do with the commodity, agreeing with how many there are. */
function verb(side: 'demand' | 'supply', count: number): string {
  if (side === 'demand') return count === 1 ? 'buys' : 'buy'
  return count === 1 ? 'sells' : 'sell'
}

export function registerMarketTools(server: McpServer, context: ToolContext): void {
  addTool(
    server,
    context,
    {
      name: 'get_market_stats',
      title: 'Market statistics for a commodity',
      description: `Compare what stations pay for a commodity (or ask for it) across groups of markets: by system security, government, station economy, station type, owner state (such as Boom or Expansion) or colonised against original stations. Gives, for each group, how many markets there are, how many trade it, and the quartiles of price (credits a tonne) and quantity (tonnes). Each station's latest market is used, with its owner's states and its system as they were when it was seen. In the background simulation, Boom and Expansion and lower security usually raise prices, while population, station size and economy strength raise quantities.`,
      input: z.object({
        commodity: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .describe('Commodity name, such as "Agronomic Treatment" (list_commodities lists them).'),
        side: SIDE,
        group_by: z
          .enum(['none', 'security', 'government', 'economy', 'state', 'stationType', 'origin'])
          .default('none')
          .describe('What to compare.'),
        ...filterInput,
      }),
    },
    async (args, { api, names }) => {
      const stats = await api.getMarketStats({
        commodity: args.commodity,
        side: args.side,
        groupBy: args.group_by,
        ...filterQuery(names, args),
      })
      const kind = args.group_by in GROUP_KINDS ? GROUP_KINDS[args.group_by as keyof typeof GROUP_KINDS] : undefined
      const groups = stats.groups.map((g) => ({
        group: kind ? (names.label(kind, g.value) ?? g.value) : g.value,
        markets: g.markets,
        trading: g.trading,
        price: g.price,
        quantity: g.quantity,
      }))
      const commodity = stats.commodity.name ?? stats.commodity.symbol
      return {
        summary: `${commodity} (${stats.side}): ${String(stats.markets)} markets reported in the last ${String(stats.maxAge)} days, in ${String(groups.length)} groups.`,
        data: { commodity, side: stats.side, group_by: stats.groupBy, markets: stats.markets, groups },
      }
    },
  )

  addTool(
    server,
    context,
    {
      name: 'find_markets',
      title: 'Where to sell or buy a commodity',
      description: `Stations whose latest market buys a commodity (demand: where to sell it, highest price first) or sells it (supply: where to buy it, lowest price first), 10 per page, with the same filters as get_market_stats. Give near_system to look within max_distance_ly of a system and sort by distance. Each result has the price, the quantity, the owner's states and the system's security when the market was seen, and when it was reported.`,
      input: z.object({
        commodity: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .describe('Commodity name, such as "Agronomic Treatment" (list_commodities lists them).'),
        side: SIDE,
        near_system: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .optional()
          .describe('Only markets near this system (its name, ignoring case).'),
        max_distance_ly: z.number().min(0).max(500).default(50).describe('Light years from near_system.'),
        min_quantity: z
          .number()
          .int()
          .min(1)
          .max(1e9)
          .optional()
          .describe('Only markets wanting or holding at least this many tonnes.'),
        sort: z
          .enum(['price', 'distance', 'quantity', 'updated'])
          .default('price')
          .describe('"distance" needs near_system.'),
        ...filterInput,
        page: pageInput,
      }),
    },
    async (args, { api, names }) => {
      const page = await api.listMarkets({
        commodity: args.commodity,
        side: args.side,
        ...filterQuery(names, args),
        ...(args.near_system ? { nearSystem: args.near_system, maxDistance: args.max_distance_ly } : {}),
        minQuantity: args.min_quantity,
        sort: args.sort,
        page: args.page,
      })
      const markets = docsOf<MarketListing>(page).map((m) => listing(names, m))
      const { total, pages } = paging(page)
      const commodity = page.commodity.name ?? page.commodity.symbol
      return {
        summary: `${String(total)} ${total === 1 ? 'station' : 'stations'} ${verb(page.side, total)} ${commodity}; page ${String(args.page)} of ${String(pages)}.`,
        data: { commodity, side: page.side, ...paging(page), markets },
      }
    },
  )

  addTool(
    server,
    context,
    {
      name: 'list_commodities',
      title: 'List commodities',
      description:
        'The commodities station markets trade, with their categories, for the other market tools. Give a category to list only those.',
      input: z.object({
        category: z.string().trim().max(50).optional().describe('Only this category, such as "Foods" or "Minerals".'),
      }),
    },
    async (args, { api }) => {
      const all = await api.listCommodities()
      const wanted = args.category?.toLowerCase()
      const commodities = all
        .filter((c) => !wanted || c.category?.toLowerCase() === wanted)
        .map((c) => ({ name: c.name ?? c.symbol, category: c.category, rare: c.rare ? true : undefined }))
      return {
        summary: `${String(commodities.length)} ${commodities.length === 1 ? 'commodity' : 'commodities'}${args.category ? ` in ${args.category}` : ''}.`,
        data: { commodities },
      }
    },
  )

  addTool(
    server,
    context,
    {
      name: 'find_black_markets',
      title: 'Where to sell illegal or stolen goods',
      description: `Stations with a black market, where commanders sell stolen cargo and goods that are illegal at that station, 10 per page, newest market report first, or nearest first with near_system. Give commodity to find only stations whose market reported it as illegal there (the answer then includes the galactic average price markets list for it, a guide to its value). Each result lists the goods illegal at the station when its market report said so (not every report does), and has the same filters as get_market_stats: low security and Criminal (formerly Anarchy) systems are the usual smuggling targets. EDDN carries no black market prices, so none are given.`,
      input: z.object({
        commodity: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .optional()
          .describe('Only stations where this commodity is illegal, such as "Battle Weapons" or "Slaves".'),
        near_system: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .optional()
          .describe('Only stations near this system (its name, ignoring case).'),
        max_distance_ly: z.number().min(0).max(500).default(50).describe('Light years from near_system.'),
        sort: z
          .enum(['distance', 'updated', 'arrival'])
          .optional()
          .describe(
            '"distance" (nearest first; the default with near_system), "updated" (newest report first; the default without) or "arrival" (nearest the star first).',
          ),
        ...filterInput,
        page: pageInput,
      }),
    },
    async (args, { api, names }) => {
      const page = await api.listBlackMarkets({
        illegal: args.commodity,
        ...filterQuery(names, args),
        ...(args.near_system ? { nearSystem: args.near_system, maxDistance: args.max_distance_ly } : {}),
        sort: args.sort,
        page: args.page,
      })
      const stations = docsOf<BlackMarket>(page).map((b) => ({
        station: b.station.name,
        station_type: names.label('station', b.station.type),
        distance_from_star_ls:
          b.station.distance_from_star === undefined ? undefined : Math.round(b.station.distance_from_star),
        system: b.system?.name,
        distance_ly: b.distance,
        illegal_here: b.prohibited?.map((c) => c.name ?? c.symbol) ?? 'not reported',
        owner: b.owner?.name,
        owner_states: b.owner_active_states.map((s) => names.label('state', s.state) ?? s.state),
        security: b.security_level,
        government: names.label('government', b.government),
        reported_at: b.updated_at,
      }))
      const { total, pages } = paging(page)
      const commodity = page.commodity ? (page.commodity.name ?? page.commodity.symbol) : undefined
      const where = commodity ? ` where ${commodity} is illegal` : ''
      return {
        summary: `${String(total)} black ${total === 1 ? 'market' : 'markets'}${where}; page ${String(args.page)} of ${String(pages)}.`,
        data: {
          commodity,
          galactic_average_price: page.average_price,
          ...paging(page),
          stations,
        },
      }
    },
  )
}
