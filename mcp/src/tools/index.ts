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

// Every tool, and which API operations each one uses. test/coverage.test.ts checks that every
// operation in the OpenAPI spec is used by a tool or listed in EXCLUDED with a reason.

import type { McpServer } from '@modelcontextprotocol/server'

import type { ToolContext } from './common.ts'
import { registerFactionTools } from './factions.ts'
import { registerMarketTools } from './markets.ts'
import { registerOutfittingTools } from './outfitting.ts'
import { registerPlaceTools } from './places.ts'
import { registerSystemTools } from './systems.ts'

/** Each tool's name and the operationIds it reads. */
export const TOOL_OPERATIONS: Record<string, string[]> = {
  search_factions: ['listFactions'],
  get_faction: ['listFactions'],
  get_faction_history: ['listFactions'],
  search_systems: ['listSystems'],
  get_system: ['listSystems'],
  get_system_history: ['listSystems'],
  search_stations: ['listStations'],
  list_installations: ['listInstallations'],
  get_ticks: ['listTicks'],
  get_expansion_targets: ['listExpansionTargets'],
  get_powerplay_booms: ['listBoomAcquisitions', 'listBoomReinforcements'],
  get_service_health: ['getHealth'],
  get_market_stats: ['getMarketStats'],
  find_markets: ['listMarkets'],
  list_commodities: ['listCommodities'],
  find_black_markets: ['listBlackMarkets'],
  find_outfitting: ['listModules', 'listOutfitting'],
  get_outfitting_stats: ['listModules', 'getOutfittingStats'],
  list_modules: ['listModules'],
  find_shipyards: ['listShips', 'listShipyards'],
  get_shipyard_stats: ['listShips', 'getShipyardStats'],
  list_ships: ['listShips'],
  get_station_equipment: ['listStations', 'getStationOutfitting', 'getStationShipyard'],
  get_station_market: ['listStations', 'getStationMarket'],
}

/** API operations no tool offers, and why. */
export const EXCLUDED: Record<string, string> = {
  getInGameIds: 'Used by every tool to show display names, and served as the elitebgs://reference/names resource',
  getInGameIdsFor: 'The same names as getInGameIds, one kind at a time',
  renderFactionChart: 'An image of the data get_faction_history returns',
  renderSystemChart: 'An image of the data get_system_history returns',
  renderTickChart: 'An image of the ticks get_ticks returns',
}

export function registerTools(server: McpServer, context: ToolContext): void {
  registerFactionTools(server, context)
  registerSystemTools(server, context)
  registerPlaceTools(server, context)
  registerMarketTools(server, context)
  registerOutfittingTools(server, context)
}
