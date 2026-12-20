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

// Faction queries for the public API and the website.

const _ = require('lodash')

const factionModel = require('../models/ebgs_factions_v5')
const { toObjectId, oneOrMany, aggregateOptions, paginate, dropSystemLists, capHistory } = require('./mongo')

/**
 * @typedef {object} FactionFilter Lists match any of their values; names and symbols lowercase.
 * @property {string[]} [ids]
 * @property {string[]} [names]
 * @property {string} [nameBeginsWith]
 * @property {string[]} [allegiances]
 * @property {string[]} [governments]
 * @property {string[]} [systems] names of systems the faction is present in
 * @property {string[]} [systemIds]
 * @property {string[]} [activeStates] these, and the pending, recovering and influence
 *   filters, must all hold in the same system
 * @property {string[]} [pendingStates]
 * @property {string[]} [recoveringStates]
 * @property {number} [influenceGT]
 * @property {number} [influenceLT]
 */

/**
 * @typedef {object} FactionPageOptions
 * @property {{ count: number } | { from: Date, to: Date } | null} history
 * @property {{ names: string[] } | { ids: string[] } | null} historySystems only these
 *   systems' history (filterSystemInHistory)
 * @property {boolean} systemDetails each presence with its system's record
 * @property {boolean} minimal without the presences
 * @property {number | string} page
 */

/** @param {FactionFilter} filter */
function factionQuery(filter) {
  const query = {}
  if (filter.ids) query._id = oneOrMany(filter.ids.map(toObjectId))
  if (filter.names) query.name_lower = oneOrMany(filter.names)
  if (filter.allegiances) query.allegiance = oneOrMany(filter.allegiances)
  if (filter.governments) query.government = oneOrMany(filter.governments)
  if (filter.nameBeginsWith !== undefined) {
    query.name_lower = { $regex: new RegExp(`^${_.escapeRegExp(filter.nameBeginsWith)}`) }
  }
  if (filter.systems) query['faction_presence.system_name_lower'] = oneOrMany(filter.systems)
  if (filter.systemIds) query['faction_presence.system_id'] = oneOrMany(filter.systemIds.map(toObjectId))
  const presence = {}
  for (const [key, field] of [
    ['activeStates', 'active_states'],
    ['pendingStates', 'pending_states'],
    ['recoveringStates', 'recovering_states'],
  ]) {
    if (filter[key]) presence[field] = { $elemMatch: { state: oneOrMany(filter[key]) } }
  }
  if (filter.influenceGT !== undefined || filter.influenceLT !== undefined) {
    presence.influence = {}
    if (filter.influenceGT !== undefined) presence.influence.$gt = filter.influenceGT
    if (filter.influenceLT !== undefined) presence.influence.$lt = filter.influenceLT
  }
  if (!_.isEmpty(presence)) query.faction_presence = { $elemMatch: presence }
  return query
}

/** An $expr condition keeping only the given systems' history, or null for all. */
function historySystemCondition(historySystems) {
  if (!historySystems) return null
  if ('names' in historySystems) return { $in: ['$system_lower', historySystems.names] }
  return { $in: ['$system_id', historySystems.ids.map(toObjectId)] }
}

/**
 * One page of factions, with their history and system details when asked for.
 *
 * @param {FactionFilter} filter
 * @param {FactionPageOptions} options
 */
async function findFactionsPage(filter, { history, historySystems, systemDetails, minimal, page }) {
  const query = factionQuery(filter)
  const aggregate = factionModel.aggregate().option(aggregateOptions)
  aggregate.match(query).addFields({
    system_ids: { $map: { input: '$faction_presence', as: 'system_info', in: '$$system_info.system_id' } },
  })
  const countAggregate = factionModel.aggregate().option(aggregateOptions)
  countAggregate.match(query)

  if (history) {
    const matchConditions = [{ $eq: ['$faction_id', '$$id'] }]
    const dropIds = { $project: { faction_id: 0, faction_name: 0, faction_name_lower: 0 } }
    const systemCondition = historySystemCondition(historySystems)
    if (history.count) {
      // The latest count entries in each system
      matchConditions.push(systemCondition ?? { $in: ['$system_id', '$$system_id'] })
      aggregate.lookup({
        from: 'ebgshistoryfactionv5',
        as: 'history',
        let: { id: '$_id', system_id: '$system_ids' },
        pipeline: [
          { $match: { $expr: { $and: matchConditions } } },
          dropSystemLists,
          { $sort: { system_id: 1.0, updated_at: -1.0 } },
          { $group: { _id: { system_id: '$system_id' }, docs: { $push: '$$ROOT' } } },
          { $project: { top: { $slice: ['$docs', history.count] } } },
          { $unwind: { path: '$top' } },
          { $replaceRoot: { newRoot: '$top' } },
          // $group does not keep order
          { $sort: { system_id: 1, updated_at: -1 } },
          dropIds,
          capHistory,
        ],
      })
    } else {
      matchConditions.push({ $gte: ['$updated_at', history.from] }, { $lte: ['$updated_at', history.to] })
      if (systemCondition) matchConditions.push(systemCondition)
      aggregate.lookup({
        from: 'ebgshistoryfactionv5',
        as: 'history',
        let: { id: '$_id' },
        pipeline: [{ $match: { $expr: { $and: matchConditions } } }, dropSystemLists, dropIds, capHistory],
      })
    }
  }

  const objectToMerge = {}
  if (systemDetails) {
    aggregate.lookup({
      from: 'ebgssystemv5',
      as: 'system_details',
      let: { system_ids: '$system_ids' },
      pipeline: [{ $match: { $expr: { $in: ['$_id', '$$system_ids'] } } }],
    })
    objectToMerge.system_details = {
      $arrayElemAt: [
        {
          $filter: {
            input: '$system_details',
            as: 'system',
            cond: { $eq: ['$$system._id', '$$system_info.system_id'] },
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
        in: { $mergeObjects: ['$$system_info', objectToMerge] },
      },
    },
  })
  if (minimal) aggregate.project({ faction_presence: 0 })
  aggregate.project({ system_ids: 0, system_details: 0 })

  return paginate(factionModel, aggregate, countAggregate, page)
}

/** A faction's id and name, or null when there is none with that id. */
async function findFactionName(id) {
  return factionModel.findOne({ _id: id }, { _id: 1, name: 1, name_lower: 1 }).lean()
}

module.exports = { findFactionsPage, findFactionName }
