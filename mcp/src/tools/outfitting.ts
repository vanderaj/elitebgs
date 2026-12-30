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

// Tools for station outfitting and shipyards: where modules and ships are sold, how often
// groups of stations sell them, what one station sells, and the modules and ships themselves.

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { type Api, ApiError, docsOf, type Module, type Ship, type Station, type StockListing } from '../api/client.ts'
import type { Names } from '../names.ts'
import { addTool, InputError, nameInput, pageInput, paging, trimmed, type ToolContext } from './common.ts'
import { filterInput, filterQuery, GROUP_KINDS } from './markets.ts'

const MAX_ITEMS = 10
const LISTED = 100

/** A module or ship, as the API lists them. */
interface Item {
  symbol: string
  name: string
}

/**
 * The symbols of the modules or ships a caller named, by display name or symbol, ignoring
 * case. An unknown or ambiguous name is an InputError suggesting names that contain it.
 */
export function symbolsOf(items: Item[], inputs: string[], what: 'module' | 'ship', lister: string): string[] {
  return inputs.map((input) => {
    const wanted = input.trim().toLowerCase()
    const exact = items.filter((item) => item.name.toLowerCase() === wanted || item.symbol === wanted)
    const [only] = exact
    if (only && exact.length === 1) return only.symbol
    if (exact.length > 1) {
      throw new InputError(
        `Several ${what}s are called "${input.slice(0, 60)}": give one of the symbols ${exact.map((item) => item.symbol).join(', ')}.`,
      )
    }
    const close = items.filter((item) => item.name.toLowerCase().includes(wanted)).slice(0, MAX_ITEMS)
    throw new InputError(
      close.length > 0
        ? `No ${what} is called "${input.slice(0, 60)}". Did you mean: ${close.map((item) => item.name).join('; ')}?`
        : `No ${what} is called "${input.slice(0, 60)}"; ${lister} lists them.`,
    )
  })
}

function listing(names: Names, s: StockListing) {
  return {
    station: s.station.name,
    station_type: names.label('station', s.station.type),
    economy: names.label('economy', s.station.economy),
    distance_from_star_ls:
      s.station.distance_from_star === undefined ? undefined : Math.round(s.station.distance_from_star),
    system: s.system?.name,
    distance_ly: s.distance,
    owner: s.owner?.name,
    owner_states: s.owner_active_states.map((state) => names.label('state', state.state) ?? state.state),
    security: s.security_level,
    government: names.label('government', s.government),
    population: s.population,
    origin: s.origin,
    reported_at: s.updated_at,
  }
}

const itemsInput = (what: 'module' | 'ship', example: string, lister: string) =>
  z
    .array(z.string().trim().min(1).max(100))
    .min(1)
    .max(MAX_ITEMS)
    .describe(
      `${what === 'module' ? 'Modules' : 'Ships'} by name, such as ${example}, or symbol (${lister} lists them). With several, only stations selling every one count.`,
    )

const MODULES = itemsInput('module', '"5A Frame Shift Drive" or "2F Pulse Laser (Gimballed)"', 'list_modules')
const SHIPS = itemsInput('ship', '"Python" or "Type-9 Heavy"', 'list_ships')

const GROUP_BY = z
  .enum(['none', 'security', 'government', 'economy', 'state', 'stationType', 'origin'])
  .default('none')
  .describe('What to compare.')

const nearInput = {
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
}

function groupLabel(names: Names, groupBy: string, value: string): string {
  const kind = groupBy in GROUP_KINDS ? GROUP_KINDS[groupBy as keyof typeof GROUP_KINDS] : undefined
  return kind ? (names.label(kind, value) ?? value) : value
}

// The station a tool names, with its system when several share the name
const stationInput = {
  station: nameInput.describe('The station name, ignoring case.'),
  system: z.string().trim().min(1).max(100).optional().describe('Its system, when the name is not unique.'),
}

/** The one station called this (in this system); an InputError when none or several are. */
async function oneStation(api: Api, args: { station: string; system?: string | undefined }): Promise<Station> {
  const found = docsOf<Station>(
    await api.listStations({ name: [args.station], system: args.system ? [args.system] : undefined }),
  )
  const [station] = found
  if (!station) {
    throw new InputError(`No station is called "${args.station.slice(0, 60)}"${args.system ? ' in that system' : ''}.`)
  }
  if (found.length > 1) {
    throw new InputError(
      `Several stations are called "${args.station.slice(0, 60)}": give system, one of ${found.map((s) => s.system).join(', ')}.`,
    )
  }
  return station
}

// "1 commodity", "3 commodities"
function commodities(n: number): string {
  return `${String(n)} ${n === 1 ? 'commodity' : 'commodities'}`
}

// The most commodities a market answer lists on each side
const MAX_COMMODITIES = 100

/** The station's report, or null when it has none (the API's 404). */
async function orNone<T>(answer: Promise<T>): Promise<T | null> {
  try {
    return await answer
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null
    throw error
  }
}

export function registerOutfittingTools(server: McpServer, context: ToolContext): void {
  addTool(
    server,
    context,
    {
      name: 'find_outfitting',
      title: 'Where to buy modules',
      description: `Stations whose latest outfitting report sells every module asked about, newest report first, 10 per page, with the same filters as get_market_stats (owner state, security, government, economy, station type, colonised or original, population). Give near_system to look within max_distance_ly of a system, nearest first. Each result has the station's distance from the star, its owner's states and its system's security when it was reported. Outfitting is reported through EDDN when a commander opens it, and reports older than 30 days are deleted.`,
      input: z.object({ modules: MODULES, ...nearInput, ...filterInput, page: pageInput }),
    },
    async (args, { api, names }) => {
      const module = symbolsOf(await api.listModules(), args.modules, 'module', 'list_modules')
      const page = await api.listOutfitting({
        module,
        ...filterQuery(names, args),
        ...(args.near_system ? { nearSystem: args.near_system, maxDistance: args.max_distance_ly } : {}),
        sort: args.sort,
        page: args.page,
      })
      const stations = docsOf<StockListing>(page).map((s) => listing(names, s))
      const { total, pages } = paging(page)
      const wanted = page.modules.map((m) => m.name).join(', ')
      return {
        summary: `${String(total)} ${total === 1 ? 'station sells' : 'stations sell'} ${wanted}; page ${String(args.page)} of ${String(pages)}.`,
        data: { modules: wanted, ...paging(page), stations },
      }
    },
  )

  addTool(
    server,
    context,
    {
      name: 'get_outfitting_stats',
      title: 'How often stations sell modules',
      description: `Over the stations that match the filters and have reported their outfitting, how many sell every module asked about, in groups: by system security, government, station economy, station type, owner state, or colonised against original stations. Shows which kinds of station are likeliest to stock a module.`,
      input: z.object({ modules: MODULES, group_by: GROUP_BY, ...filterInput }),
    },
    async (args, { api, names }) => {
      const module = symbolsOf(await api.listModules(), args.modules, 'module', 'list_modules')
      const stats = await api.getOutfittingStats({ module, groupBy: args.group_by, ...filterQuery(names, args) })
      const groups = stats.groups.map((g) => ({
        group: groupLabel(names, stats.groupBy, g.value),
        stations: g.stations,
        selling: g.selling,
      }))
      const wanted = stats.modules.map((m) => m.name).join(', ')
      return {
        summary: `${wanted}: ${String(stats.stations)} stations reported their outfitting in the last ${String(stats.maxAge)} days, in ${String(groups.length)} groups.`,
        data: { modules: wanted, group_by: stats.groupBy, stations: stats.stations, groups },
      }
    },
  )

  addTool(
    server,
    context,
    {
      name: 'list_modules',
      title: 'List modules',
      description: `The modules outfitting can sell, by the names the other outfitting tools accept ("5A Frame Shift Drive", "2F Pulse Laser (Gimballed)"), with their category, class and rating. Give search (part of the name) or category to narrow the list; at most ${String(LISTED)} are listed.`,
      input: z.object({
        search: z.string().trim().max(100).optional().describe('Part of the name, such as "Frame Shift Drive".'),
        category: z.enum(['hardpoint', 'utility', 'standard', 'internal']).optional(),
      }),
    },
    async (args, { api }) => {
      const wanted = args.search?.toLowerCase()
      const matching = (await api.listModules()).filter(
        (m: Module) =>
          (!wanted || m.name.toLowerCase().includes(wanted)) && (!args.category || m.category === args.category),
      )
      const { items, total, omitted } = trimmed(matching, LISTED)
      return {
        summary: `${String(total)} ${total === 1 ? 'module' : 'modules'}${omitted ? `; the first ${String(LISTED)} listed` : ''}.`,
        data: {
          modules: items.map((m) => ({ name: m.name, category: m.category, class: m.size, rating: m.rating })),
          total,
          omitted,
        },
      }
    },
  )

  addTool(
    server,
    context,
    {
      name: 'find_shipyards',
      title: 'Where to buy ships',
      description: `Stations whose latest shipyard report sells every ship asked about, newest report first, 10 per page, with the same filters as get_market_stats. Give near_system to look within max_distance_ly of a system, nearest first. Each result has the station's distance from the star, its owner's states and its system's security when it was reported. Shipyards are reported through EDDN when a commander opens one, and reports older than 30 days are deleted.`,
      input: z.object({ ships: SHIPS, ...nearInput, ...filterInput, page: pageInput }),
    },
    async (args, { api, names }) => {
      const ship = symbolsOf(await api.listShips(), args.ships, 'ship', 'list_ships')
      const page = await api.listShipyards({
        ship,
        ...filterQuery(names, args),
        ...(args.near_system ? { nearSystem: args.near_system, maxDistance: args.max_distance_ly } : {}),
        sort: args.sort,
        page: args.page,
      })
      const stations = docsOf<StockListing>(page).map((s) => listing(names, s))
      const { total, pages } = paging(page)
      const wanted = page.ships.map((s) => s.name).join(', ')
      return {
        summary: `${String(total)} ${total === 1 ? 'station sells' : 'stations sell'} ${wanted}; page ${String(args.page)} of ${String(pages)}.`,
        data: { ships: wanted, ...paging(page), stations },
      }
    },
  )

  addTool(
    server,
    context,
    {
      name: 'get_shipyard_stats',
      title: 'How often shipyards sell ships',
      description: `Over the stations that match the filters and have reported their shipyard, how many sell every ship asked about, in groups: by system security, government, station economy, station type, owner state, or colonised against original stations.`,
      input: z.object({ ships: SHIPS, group_by: GROUP_BY, ...filterInput }),
    },
    async (args, { api, names }) => {
      const ship = symbolsOf(await api.listShips(), args.ships, 'ship', 'list_ships')
      const stats = await api.getShipyardStats({ ship, groupBy: args.group_by, ...filterQuery(names, args) })
      const groups = stats.groups.map((g) => ({
        group: groupLabel(names, stats.groupBy, g.value),
        stations: g.stations,
        selling: g.selling,
      }))
      const wanted = stats.ships.map((s) => s.name).join(', ')
      return {
        summary: `${wanted}: ${String(stats.stations)} shipyards reported in the last ${String(stats.maxAge)} days, in ${String(groups.length)} groups.`,
        data: { ships: wanted, group_by: stats.groupBy, stations: stats.stations, groups },
      }
    },
  )

  addTool(
    server,
    context,
    {
      name: 'list_ships',
      title: 'List ships',
      description: 'The ships shipyards can sell, by the names the other shipyard tools accept.',
      input: z.object({}),
    },
    async (_args, { api }) => {
      const ships = (await api.listShips()).map((s: Ship) => s.name)
      return { summary: `${String(ships.length)} ships.`, data: { ships } }
    },
  )

  addTool(
    server,
    context,
    {
      name: 'get_station_equipment',
      title: 'What a station sells',
      description:
        'The modules and ships one station sold when it last reported its outfitting and shipyard (each absent when never reported, or not for 30 days). Name the station, and its system when several stations share the name.',
      input: z.object(stationInput),
    },
    async (args, { api }) => {
      const station = await oneStation(api, args)
      const [outfitting, shipyard] = await Promise.all([
        orNone(api.getStationOutfitting(station._id)),
        orNone(api.getStationShipyard(station._id)),
      ])
      const parts = [
        outfitting ? `${String(outfitting.modules.length)} modules` : 'no outfitting reported',
        shipyard ? `${String(shipyard.ships.length)} ships` : 'no shipyard reported',
      ]
      return {
        summary: `${station.name}${station.system ? ` (${station.system})` : ''}: ${parts.join(', ')}.`,
        data: {
          station: station.name,
          system: station.system,
          outfitting: outfitting
            ? { reported_at: outfitting.updated_at, modules: outfitting.modules.map((m) => m.name) }
            : undefined,
          shipyard: shipyard
            ? { reported_at: shipyard.updated_at, ships: shipyard.ships.map((s) => s.name) }
            : undefined,
        },
      }
    },
  )

  addTool(
    server,
    context,
    {
      name: 'get_station_market',
      title: 'A station’s market',
      description:
        'One station’s market as last reported: the commodities it sells (its price and stock) and buys (the price it pays and its demand), and the goods illegal there when the report said. Absent when never reported, or not for 30 days. Name the station, and its system when several stations share the name. Prices move with the background simulation, so they are a guide.',
      input: z.object(stationInput),
    },
    async (args, { api }) => {
      const station = await oneStation(api, args)
      const market = await orNone(api.getStationMarket(station._id))
      const where = `${station.name}${station.system ? ` (${station.system})` : ''}`
      if (!market) {
        return { summary: `${where}: no market reported.`, data: { station: station.name, system: station.system } }
      }
      const nameOf = (c: { symbol: string; name?: string }) => c.name ?? c.symbol
      const sells = market.commodities
        .filter((c) => c.stock > 0 && c.buy_price > 0)
        .map((c) => ({ commodity: nameOf(c.commodity), price: c.buy_price, stock: c.stock }))
      const buys = market.commodities
        .filter((c) => c.demand > 1 && c.sell_price > 0)
        .map((c) => ({ commodity: nameOf(c.commodity), price: c.sell_price, demand: c.demand }))
      const sold = trimmed(sells, MAX_COMMODITIES)
      const bought = trimmed(buys, MAX_COMMODITIES)
      const illegal = market.prohibited.map((c) => nameOf(c))
      return {
        summary: `${where}: sells ${commodities(sells.length)}, buys ${commodities(buys.length)}${illegal.length ? `, ${String(illegal.length)} illegal` : ''}.`,
        data: {
          station: station.name,
          system: station.system,
          reported_at: market.updated_at,
          sells: sold.items,
          ...(sold.omitted ? { sells_omitted: sold.omitted } : {}),
          buys: bought.items,
          ...(bought.omitted ? { buys_omitted: bought.omitted } : {}),
          illegal,
        },
      }
    },
  )
}
