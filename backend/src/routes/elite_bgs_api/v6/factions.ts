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

import { findFactionsPage } from '../../../data/factions.ts'
import { checkHistoryLimit } from '../../../modules/utilities/history_limit.ts'
import { HttpError } from '../../../modules/utilities/http_error.ts'
import { objCache } from '../../../modules/utilities/rediscache.ts'

import { apiQuery, beginsWith, hasFilter, historyWindow, lowerList, optionalList, pageOf } from './query.ts'

export const router = express.Router()

router.get('/', cors(), async (req, res, next) => {
  // SHA 256 is a strong hash function that will produce unique hashes on even similar URLs
  const urlHash = crypto.createHash('sha256').update(req.originalUrl).digest('hex')

  // Check the in memory object cache for the URL
  const factionData = await objCache().getKey(urlHash)
  if (factionData !== null) {
    res.status(200).send(JSON.parse(factionData))
    return
  }

  try {
    const q = apiQuery(req)
    const filter = {
      ids: optionalList(q.id),
      names: lowerList(q.name),
      nameBeginsWith: beginsWith(q),
      allegiances: lowerList(q.allegiance),
      governments: lowerList(q.government),
      systems: lowerList(q.system),
      systemIds: optionalList(q.systemId),
      activeStates: lowerList(q.activeState),
      pendingStates: lowerList(q.pendingState),
      recoveringStates: lowerList(q.recoveringState),
      influenceGT: q.influenceGT ? Number(q.influenceGT) : undefined,
      influenceLT: q.influenceLT ? Number(q.influenceLT) : undefined,
    }
    const history = historyWindow(q)
    const minimal = q.minimal === 'true'
    if (history && minimal) {
      throw new HttpError(400, 'Minimal cannot work with History')
    }
    if (!hasFilter(filter)) {
      throw new HttpError(400, 'Add at least 1 query parameter to limit traffic')
    }
    // filterSystemInHistory: only the history of the systems asked for
    let historySystems: { names: string[] } | { ids: string[] } | null = null
    if (q.filterSystemInHistory === 'true') {
      const names = lowerList(q.system)
      const ids = optionalList(q.systemId)
      if (names) historySystems = { names }
      else if (ids) historySystems = { ids }
    }
    const result = checkHistoryLimit(
      await findFactionsPage(filter, {
        history,
        historySystems,
        systemDetails: q.systemDetails === 'true',
        minimal,
        page: pageOf(q),
      }),
      ['history'],
    )

    // Store the result in the cache (Redis, when it is on)
    objCache().setKey(urlHash, JSON.stringify(result))

    res.status(200).json(result)
  } catch (err) {
    next(err)
  }
})
