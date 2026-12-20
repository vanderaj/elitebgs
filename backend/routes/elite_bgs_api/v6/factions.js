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
const mongoose = require('mongoose')
const cors = require('cors')
const _ = require('lodash')

const redisCache = require('../../../modules/utilities/rediscache')
const crypto = require('crypto')

const utilities = require('../../../modules/utilities')
const { HttpError } = require('../../../modules/utilities/http_error')
const { dropSystemLists, capHistory, checkHistoryLimit } = require('../../../modules/utilities/history_limit')

let router = express.Router()
let ObjectId = mongoose.Types.ObjectId
// ObjectId is a class from Mongoose 7 (bson 5) on; it can't be called as a converter
const toObjectId = (id) => new ObjectId(id)
let recordsPerPage = 10
let aggregateOptions = {
  maxTimeMS: 60000,
}

router.get('/', cors(), async (req, res, next) => {
  // SHA 256 is a strong hash function that will produce unique hashes on even similar URLs
  let urlHash = crypto.createHash('sha256').update(req.originalUrl).digest('hex')

  // Check the in memory object cache for the URL
  const factionData = await redisCache.objCache.getKey(urlHash)
  if (factionData != null) {
    res.status(200).send(JSON.parse(factionData))
    return
  }

  try {
    let query = {}
    let page = 1
    let history = false
    let minimal = false
    let greaterThanTime
    let lesserThanTime
    let count

    if (req.query.id) {
      query._id = utilities.arrayOrNot(req.query.id, toObjectId)
    }
    if (req.query.name) {
      query.name_lower = utilities.arrayOrNot(req.query.name, _.toLower)
    }
    if (req.query.allegiance) {
      query.allegiance = utilities.arrayOrNot(req.query.allegiance, _.toLower)
    }
    if (req.query.government) {
      query.government = utilities.arrayOrNot(req.query.government, _.toLower)
    }
    if (req.query.beginsWith || (req.query.beginsWith === '' && req.query.page)) {
      query.name_lower = {
        $regex: new RegExp(`^${_.escapeRegExp(req.query.beginsWith.toLowerCase())}`),
      }
    }
    if (req.query.system) {
      query['faction_presence.system_name_lower'] = utilities.arrayOrNot(req.query.system, _.toLower)
    }
    if (req.query.systemId) {
      query['faction_presence.system_id'] = utilities.arrayOrNot(req.query.systemId, toObjectId)
    }
    // The state and influence filters must all hold in the same system
    const presence = {}
    for (const [param, field] of [
      ['activeState', 'active_states'],
      ['pendingState', 'pending_states'],
      ['recoveringState', 'recovering_states'],
    ]) {
      if (req.query[param]) {
        presence[field] = { $elemMatch: { state: utilities.arrayOrNot(req.query[param], _.toLower) } }
      }
    }
    if (req.query.influenceGT || req.query.influenceLT) {
      presence.influence = {}
      if (req.query.influenceGT) presence.influence.$gt = +req.query.influenceGT
      if (req.query.influenceLT) presence.influence.$lt = +req.query.influenceLT
    }
    if (!_.isEmpty(presence)) {
      query['faction_presence'] = { $elemMatch: presence }
    }
    if (req.query.minimal === 'true') {
      minimal = true
    }
    if (req.query.page) {
      page = req.query.page
    }
    if (req.query.timeMin && req.query.timeMax) {
      history = true
      greaterThanTime = new Date(Number(req.query.timeMin))
      lesserThanTime = new Date(Number(req.query.timeMax))
    }
    if (req.query.timeMin && !req.query.timeMax) {
      history = true
      greaterThanTime = new Date(Number(req.query.timeMin))
      lesserThanTime = new Date(Number(+req.query.timeMin + 604800000)) // Adding seven days worth of milliseconds
    }
    if (!req.query.timeMin && req.query.timeMax) {
      history = true
      greaterThanTime = new Date(Number(+req.query.timeMax - 604800000)) // Subtracting seven days worth of milliseconds
      lesserThanTime = new Date(Number(req.query.timeMax))
    }
    if (req.query.count) {
      history = true
      count = +req.query.count
    }
    if (history) {
      let result = await getFactions(
        query,
        {
          greater: greaterThanTime,
          lesser: lesserThanTime,
          count: count,
        },
        minimal,
        page,
        req,
      )

      // Store the result in redis
      redisCache.objCache.setKey(urlHash, JSON.stringify(result))

      res.status(200).json(result)
    } else {
      let result = await getFactions(query, {}, minimal, page, req)

      // Store the result in redis
      redisCache.objCache.setKey(urlHash, JSON.stringify(result))

      res.status(200).json(result)
    }
  } catch (err) {
    next(err)
  }
})

// With filterSystemInHistory, an $expr condition that keeps only the requested systems' history
function historySystemFilter(request) {
  if (request.query.filterSystemInHistory !== 'true') return null
  const list = (v) => (Array.isArray(v) ? v : [v])
  if (request.query.system) {
    return { $in: ['$system_lower', list(request.query.system).map(_.toLower)] }
  }
  if (request.query.systemId) {
    return { $in: ['$system_id', list(request.query.systemId).map(toObjectId)] }
  }
  return null
}

async function getFactions(query, history, minimal, page, request) {
  let factionModel = require('../../../models/ebgs_factions_v5')
  let aggregate = factionModel.aggregate().option(aggregateOptions)
  aggregate.match(query).addFields({
    system_ids: {
      $map: {
        input: '$faction_presence',
        as: 'system_info',
        in: '$$system_info.system_id',
      },
    },
  })

  let countAggregate = factionModel.aggregate().option(aggregateOptions)
  countAggregate.match(query)

  if (!_.isEmpty(history)) {
    if (minimal) {
      throw new HttpError(400, 'Minimal cannot work with History')
    }
    let lookupMatchAndArray = [
      {
        $eq: ['$faction_id', '$$id'],
      },
    ]
    if (history.count) {
      const systemFilter = historySystemFilter(request)
      if (systemFilter) {
        lookupMatchAndArray.push(systemFilter)
      } else {
        lookupMatchAndArray.push({
          $in: ['$system_id', '$$system_id'],
        })
      }
      aggregate.lookup({
        from: 'ebgshistoryfactionv5',
        as: 'history',
        let: { id: '$_id', system_id: '$system_ids' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: lookupMatchAndArray,
              },
            },
          },
          dropSystemLists,
          {
            $sort: {
              system_id: 1.0,
              updated_at: -1.0,
            },
          },
          {
            $group: {
              _id: {
                system_id: '$system_id',
              },
              docs: {
                $push: '$$ROOT',
              },
            },
          },
          {
            $project: {
              top: {
                $slice: ['$docs', history.count],
              },
            },
          },
          {
            $unwind: {
              path: '$top',
            },
          },
          {
            $replaceRoot: {
              newRoot: '$top',
            },
          },
          {
            // $group does not keep order
            $sort: { system_id: 1, updated_at: -1 },
          },
          {
            $project: {
              faction_id: 0,
              faction_name: 0,
              faction_name_lower: 0,
            },
          },
          capHistory,
        ],
      })
    } else {
      lookupMatchAndArray.push(
        {
          $gte: ['$updated_at', new Date(history.greater)],
        },
        {
          $lte: ['$updated_at', new Date(history.lesser)],
        },
      )
      const systemFilter = historySystemFilter(request)
      if (systemFilter) {
        lookupMatchAndArray.push(systemFilter)
      }
      aggregate.lookup({
        from: 'ebgshistoryfactionv5',
        as: 'history',
        let: { id: '$_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: lookupMatchAndArray,
              },
            },
          },
          dropSystemLists,
          {
            $project: {
              faction_id: 0,
              faction_name: 0,
              faction_name_lower: 0,
            },
          },
          capHistory,
        ],
      })
    }
  }

  let objectToMerge = {}

  if (request.query.systemDetails === 'true') {
    aggregate.lookup({
      from: 'ebgssystemv5',
      as: 'system_details',
      let: { system_ids: '$system_ids' },
      pipeline: [
        {
          $match: {
            $expr: {
              $in: ['$_id', '$$system_ids'],
            },
          },
        },
      ],
    })
    objectToMerge['system_details'] = {
      $arrayElemAt: [
        {
          $filter: {
            input: '$system_details',
            as: 'system',
            cond: {
              $eq: ['$$system._id', '$$system_info.system_id'],
            },
          },
        },
        0,
      ],
    }
  }

  aggregate.addFields({
    faction_presence: {
      $map: {
        input: '$faction_presence',
        as: 'system_info',
        in: {
          $mergeObjects: ['$$system_info', objectToMerge],
        },
      },
    },
  })

  if (minimal) {
    aggregate.project({
      faction_presence: 0,
    })
  }

  aggregate.project({
    system_ids: 0,
    system_details: 0,
  })

  if (_.isEmpty(query)) {
    throw new HttpError(400, 'Add at least 1 query parameter to limit traffic')
  }

  aggregate.allowDiskUse(true)

  return checkHistoryLimit(
    await factionModel.aggregatePaginate(aggregate, {
      page,
      countQuery: countAggregate,
      limit: recordsPerPage,
      customLabels: {
        totalDocs: 'total',
        totalPages: 'pages',
      },
    }),
    ['history'],
  )
}

module.exports = router
