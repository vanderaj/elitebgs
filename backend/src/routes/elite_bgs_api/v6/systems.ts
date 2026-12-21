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

import crypto from 'node:crypto'

import cors from 'cors'
import express from 'express'

import { type SystemFilter, findSystemsPage } from '../../../data/systems.ts'
import { checkHistoryLimit } from '../../../modules/utilities/history_limit.ts'
import { HttpError } from '../../../modules/utilities/http_error.ts'
import { objCache } from '../../../modules/utilities/rediscache.ts'

import { apiQuery, beginsWith, hasFilter, historyWindow, lowerList, optionalList, pageOf } from './query.ts'

export const router = express.Router()

router.get('/', cors(), async (req, res, next) => {
  // SHA 256 is a strong hash function that will produce unique hashes on even similar URLs
  const urlHash = crypto.createHash('sha256').update(req.originalUrl).digest('hex')

  // Check the in memory object cache for the URL
  const systemData = await objCache().getKey(urlHash)
  if (systemData !== null) {
    res.status(200).send(JSON.parse(systemData))
    return
  }

  try {
    const q = apiQuery(req)
    if (Number(q.referenceDistanceMin) && Number(q.referenceDistanceMin) !== 0) {
      if (Number(q.referenceDistance) > Number(q.referenceDistanceMin) + 10) {
        throw new HttpError(400, 'referenceDistance cannot be more than 10 LY of referenceDistanceMin')
      }
    } else if (Number(q.referenceDistance) > 30) {
      throw new HttpError(
        400,
        'referenceDistance cannot be more than 30 LY. Use referenceDistanceMin to calculate a shell',
      )
    }
    let reference: SystemFilter['reference']
    if (q.referenceSystem || q.referenceSystemId) {
      const around = {
        distance: q.referenceDistance ? Number(q.referenceDistance) : 20,
        distanceMin: q.referenceDistanceMin ? Number(q.referenceDistanceMin) : 0,
        excludeInner: q.sphere !== 'true' && Boolean(q.referenceDistanceMin),
        sphere: q.sphere === 'true',
      }
      reference = q.referenceSystem
        ? { name: q.referenceSystem.toLowerCase(), ...around }
        : { id: q.referenceSystemId ?? '', ...around }
    }
    const filter: SystemFilter = {
      ids: optionalList(q.id),
      names: lowerList(q.name),
      nameBeginsWith: beginsWith(q),
      allegiances: lowerList(q.allegiance),
      governments: lowerList(q.government),
      states: lowerList(q.state),
      primaryEconomies: lowerList(q.primaryEconomy),
      secondaryEconomies: lowerList(q.secondaryEconomy),
      securities: lowerList(q.security),
      factionNames: lowerList(q.faction),
      factionIds: optionalList(q.factionId),
      reference,
      activeStates: lowerList(q.activeState),
      pendingStates: lowerList(q.pendingState),
      recoveringStates: lowerList(q.recoveringState),
      influence:
        q.influenceGT || q.influenceLT
          ? {
              ...(q.influenceGT ? { gt: Number(q.influenceGT) } : {}),
              ...(q.influenceLT ? { lt: Number(q.influenceLT) } : {}),
            }
          : undefined,
      factionAllegiances: lowerList(q.factionAllegiance),
      factionGovernments: lowerList(q.factionGovernment),
    }
    const history = historyWindow(q)
    const minimal = q.minimal === 'true'
    if (history && minimal) {
      throw new HttpError(400, 'Minimal cannot work with History')
    }
    if (!hasFilter(filter)) {
      throw new HttpError(400, 'Add at least 1 query parameter to limit traffic')
    }
    // Only with a faction filter: it narrows which factions count, it isn't a filter itself
    filter.factionControl = q.factionControl === 'true'
    const result = checkHistoryLimit(
      await findSystemsPage(filter, {
        history,
        factionHistory: q.factionHistory === 'true',
        factionDetails: q.factionDetails === 'true',
        minimal,
        page: pageOf(q),
      }),
      ['history', 'faction_history'],
    )

    // Store the result in the cache (Redis, when it is on)
    objCache().setKey(urlHash, JSON.stringify(result))

    res.status(200).json(result)
  } catch (err) {
    next(err)
  }
})
