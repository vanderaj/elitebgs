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

'use strict'

const express = require('express')
const cors = require('cors')

const redisCache = require('../../../modules/utilities/rediscache')
const crypto = require('crypto')

const { HttpError } = require('../../../modules/utilities/http_error')
const { checkHistoryLimit } = require('../../../modules/utilities/history_limit')
const { findSystemsPage } = require('../../../data/systems')
const { optionalList, lowerList, beginsWith, historyWindow, hasFilter } = require('./query')

let router = express.Router()

router.get('/', cors(), async (req, res, next) => {
  // SHA 256 is a strong hash function that will produce unique hashes on even similar URLs
  let urlHash = crypto.createHash('sha256').update(req.originalUrl).digest('hex')

  // Check the in memory object cache for the URL
  const systemData = await redisCache.objCache.getKey(urlHash)
  if (systemData != null) {
    res.status(200).send(JSON.parse(systemData))
    return
  }

  try {
    const q = req.query
    if (+q.referenceDistanceMin && +q.referenceDistanceMin !== 0) {
      if (+q.referenceDistance > +q.referenceDistanceMin + 10) {
        throw new HttpError(400, 'referenceDistance cannot be more than 10 LY of referenceDistanceMin')
      }
    } else if (+q.referenceDistance > 30) {
      throw new HttpError(
        400,
        'referenceDistance cannot be more than 30 LY. Use referenceDistanceMin to calculate a shell',
      )
    }
    let reference
    if (q.referenceSystem || q.referenceSystemId) {
      reference = {
        ...(q.referenceSystem ? { name: q.referenceSystem.toLowerCase() } : { id: q.referenceSystemId }),
        distance: q.referenceDistance ? +q.referenceDistance : 20,
        distanceMin: q.referenceDistanceMin ? +q.referenceDistanceMin : 0,
        excludeInner: q.sphere !== 'true' && Boolean(q.referenceDistanceMin),
        sphere: q.sphere === 'true',
      }
    }
    const filter = {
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
              ...(q.influenceGT ? { gt: +q.influenceGT } : {}),
              ...(q.influenceLT ? { lt: +q.influenceLT } : {}),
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
        page: q.page || 1,
      }),
      ['history', 'faction_history'],
    )

    // Store the result in redis
    redisCache.objCache.setKey(urlHash, JSON.stringify(result))

    res.status(200).json(result)
  } catch (err) {
    next(err)
  }
})

module.exports = router
