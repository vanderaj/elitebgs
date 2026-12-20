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
const _ = require('lodash')

const redisCache = require('../../../modules/utilities/rediscache')
const crypto = require('crypto')

let router = express.Router()

router.get('/', cors(), async (req, res, next) => {
  // SHA 256 is a strong hash function that will produce unique hashes on even similar URLs
  let urlHash = crypto.createHash('sha256').update(req.originalUrl).digest('hex')

  // Check the in memory object cache for the URL
  const tickData = await redisCache.objCache.getKey(urlHash)
  if (tickData != null) {
    res.status(200).send(JSON.parse(tickData))
    return
  }

  try {
    // The window is on when the tick happened (time), not when the record was written
    // (updated_at): tick_listener backfills old ticks with a recent updated_at
    const WEEK = 604800000
    const timeMin = req.query.timeMin === undefined ? undefined : Number(req.query.timeMin)
    const timeMax = req.query.timeMax === undefined ? undefined : Number(req.query.timeMax)
    let query = {}
    if (timeMin !== undefined || timeMax !== undefined) {
      query = {
        time: {
          $gte: new Date(timeMin ?? timeMax - WEEK),
          $lte: new Date(timeMax ?? timeMin + WEEK),
        },
      }
    }
    let result = await getTicks(query)

    // Store the result in redis
    redisCache.objCache.setKey(urlHash, JSON.stringify(result))

    res.status(200).json(result)
  } catch (err) {
    next(err)
  }
})

async function getTicks(query) {
  let tickTimesV5Model = require('../../../models/tick_times_v5')
  let tickTimesResult = tickTimesV5Model.find(query, { __v: 0 }).sort({ time: -1 }).lean()
  if (_.isEmpty(query)) {
    return tickTimesResult.limit(1)
  } else {
    return tickTimesResult
  }
}

module.exports = router
