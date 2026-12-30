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

// The public API's list endpoints. Each checks its query string against the OpenAPI spec, then
// answers from the cache or from its query function in src/api, which does the real work.

import express, { type RequestHandler } from 'express'

import { listExpansionTargets } from '../../../api/expansion.ts'
import { listBoomAcquisitions, listBoomReinforcements } from '../../../api/powerplay.ts'
import { listFactions } from '../../../api/factions.ts'
import type { ApiQuery } from '../../../api/query.ts'
import { listInstallations } from '../../../api/installations.ts'
import {
  getMarketStats,
  getStationMarket,
  listBlackMarkets,
  listCommodities,
  listMarkets,
} from '../../../api/markets.ts'
import { getStationStock, getStockStats, listModules, listShips, listStockStations } from '../../../api/outfitting.ts'
import { listStations } from '../../../api/stations.ts'
import { listSystems } from '../../../api/systems.ts'
import { listTicks } from '../../../api/ticks.ts'
import { cachedPublicHealth } from '../../../modules/health/overview.ts'
import { validateQuery } from '../../../modules/openapi/index.ts'
import { cacheResponses } from '../../../modules/utilities/rediscache.ts'

/** Answer with what `list` returns for the request's query string. */
function answer(list: (q: ApiQuery) => Promise<unknown>): RequestHandler {
  return async (req, res) => {
    res.status(200).json(await list(req.query as ApiQuery))
  }
}

export const router = express.Router()

router.get('/factions', validateQuery('listFactions'), cacheResponses, answer(listFactions))
router.get('/systems', validateQuery('listSystems'), cacheResponses, answer(listSystems))
router.get('/stations', validateQuery('listStations'), cacheResponses, answer(listStations))
router.get('/installations', validateQuery('listInstallations'), cacheResponses, answer(listInstallations))
router.get('/ticks', validateQuery('listTicks'), cacheResponses, answer(listTicks))
router.get('/expansion-targets', validateQuery('listExpansionTargets'), cacheResponses, answer(listExpansionTargets))
router.get('/markets', validateQuery('listMarkets'), cacheResponses, answer(listMarkets))
router.get('/markets/stats', validateQuery('getMarketStats'), cacheResponses, answer(getMarketStats))
router.get('/markets/commodities', validateQuery('listCommodities'), cacheResponses, answer(listCommodities))
router.get('/markets/black-markets', validateQuery('listBlackMarkets'), cacheResponses, answer(listBlackMarkets))
router.get('/markets/station', validateQuery('getStationMarket'), cacheResponses, answer(getStationMarket))
router.get(
  '/outfitting',
  validateQuery('listOutfitting'),
  cacheResponses,
  answer((q) => listStockStations('outfitting', q)),
)
router.get(
  '/outfitting/stats',
  validateQuery('getOutfittingStats'),
  cacheResponses,
  answer((q) => getStockStats('outfitting', q)),
)
router.get('/outfitting/modules', validateQuery('listModules'), cacheResponses, answer(listModules))
router.get(
  '/outfitting/station',
  validateQuery('getStationOutfitting'),
  cacheResponses,
  answer((q) => getStationStock('outfitting', q)),
)
router.get(
  '/shipyards',
  validateQuery('listShipyards'),
  cacheResponses,
  answer((q) => listStockStations('shipyard', q)),
)
router.get(
  '/shipyards/stats',
  validateQuery('getShipyardStats'),
  cacheResponses,
  answer((q) => getStockStats('shipyard', q)),
)
router.get('/shipyards/ships', validateQuery('listShips'), cacheResponses, answer(listShips))
router.get(
  '/shipyards/station',
  validateQuery('getStationShipyard'),
  cacheResponses,
  answer((q) => getStationStock('shipyard', q)),
)
router.get(
  '/powerplay/boom-acquisitions',
  validateQuery('listBoomAcquisitions'),
  cacheResponses,
  answer(listBoomAcquisitions),
)
router.get(
  '/powerplay/boom-reinforcements',
  validateQuery('listBoomReinforcements'),
  cacheResponses,
  answer(listBoomReinforcements),
)

// Whether each service is up, and when the last EDDN message and tick arrived: the admin page's
// health without its details. The services are asked at most every 30 seconds.
router.get('/health', validateQuery('getHealth'), async (_req, res) => {
  const health = await cachedPublicHealth()
  res.set('Cache-Control', 'public, max-age=30')
  res.status(200).json(health)
})
