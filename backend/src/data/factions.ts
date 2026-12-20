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

// Faction queries for the public API and the website.

import lodash from 'lodash'
import type { Types } from 'mongoose'

import { FactionModel } from './models.ts'
import {
  type ApiDoc,
  type ApiPage,
  type HistoryWindow,
  aggregateOptions,
  byTime,
  capHistory,
  dropSystemLists,
  oneOrMany,
  paginate,
  toObjectId,
} from './mongo.ts'

/** Lists match any of their values; names and symbols lowercase. Undefined means no filter. */
export interface FactionFilter {
  ids?: string[] | undefined
  names?: string[] | undefined
  nameBeginsWith?: string | undefined
  allegiances?: string[] | undefined
  governments?: string[] | undefined
  /** names of systems the faction is present in */
  systems?: string[] | undefined
  systemIds?: string[] | undefined
  /** these, and the pending, recovering and influence filters, must all hold in the same system */
  activeStates?: string[] | undefined
  pendingStates?: string[] | undefined
  recoveringStates?: string[] | undefined
  influenceGT?: number | undefined
  influenceLT?: number | undefined
}

export interface FactionPageOptions {
  history: HistoryWindow | null
  /** only these systems' history (filterSystemInHistory) */
  historySystems: { names: string[] } | { ids: string[] } | null
  /** each presence with its system's record */
  systemDetails: boolean
  /** without the presences */
  minimal: boolean
  page: number | string
}

function factionQuery(filter: FactionFilter): Record<string, unknown> {
  const query: Record<string, unknown> = {}
  if (filter.ids) query._id = oneOrMany(filter.ids.map(toObjectId))
  if (filter.names) query.name_lower = oneOrMany(filter.names)
  if (filter.allegiances) query.allegiance = oneOrMany(filter.allegiances)
  if (filter.governments) query.government = oneOrMany(filter.governments)
  if (filter.nameBeginsWith !== undefined) {
    query.name_lower = { $regex: new RegExp(`^${lodash.escapeRegExp(filter.nameBeginsWith)}`) }
  }
  if (filter.systems) query['faction_presence.system_name_lower'] = oneOrMany(filter.systems)
  if (filter.systemIds) query['faction_presence.system_id'] = oneOrMany(filter.systemIds.map(toObjectId))
  const presence: Record<string, unknown> = {}
  for (const [key, field] of [
    ['activeStates', 'active_states'],
    ['pendingStates', 'pending_states'],
    ['recoveringStates', 'recovering_states'],
  ] as const) {
    const states = filter[key]
    if (states) presence[field] = { $elemMatch: { state: oneOrMany(states) } }
  }
  if (filter.influenceGT !== undefined || filter.influenceLT !== undefined) {
    const influence: { $gt?: number; $lt?: number } = {}
    if (filter.influenceGT !== undefined) influence.$gt = filter.influenceGT
    if (filter.influenceLT !== undefined) influence.$lt = filter.influenceLT
    presence.influence = influence
  }
  if (!lodash.isEmpty(presence)) query.faction_presence = { $elemMatch: presence }
  return query
}

/** An $expr condition keeping only the given systems' history, or null for all. */
function historySystemCondition(historySystems: FactionPageOptions['historySystems']): object | null {
  if (!historySystems) return null
  if ('names' in historySystems) return { $in: ['$system_lower', historySystems.names] }
  return { $in: ['$system_id', historySystems.ids.map(toObjectId)] }
}

/** One page of factions, with their history and system details when asked for. */
export async function findFactionsPage(
  filter: FactionFilter,
  { history, historySystems, systemDetails, minimal, page }: FactionPageOptions,
): Promise<ApiPage> {
  const query = factionQuery(filter)
  const aggregate = FactionModel.aggregate<ApiDoc>().option(aggregateOptions)
  aggregate.match(query).addFields({
    system_ids: { $map: { input: '$faction_presence', as: 'system_info', in: '$$system_info.system_id' } },
  })
  const countAggregate = FactionModel.aggregate<ApiDoc>().option(aggregateOptions)
  countAggregate.match(query)

  if (history) {
    const matchConditions: unknown[] = [{ $eq: ['$faction_id', '$$id'] }]
    const dropIds = { $project: { faction_id: 0, faction_name: 0, faction_name_lower: 0 } }
    const systemCondition = historySystemCondition(historySystems)
    if ('count' in history) {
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
        pipeline: [{ $match: { $expr: { $and: matchConditions } } }, dropSystemLists, dropIds, byTime, capHistory],
      })
    }
  }

  const objectToMerge: Record<string, unknown> = {}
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

  return paginate(FactionModel, aggregate, countAggregate, page)
}

/** A faction's or system's id and name. */
export interface NamedRecord {
  _id: Types.ObjectId
  name: string
  name_lower: string
}

/** A faction's id and name, or null when there is none with that id. */
export async function findFactionName(id: string): Promise<NamedRecord | null> {
  return FactionModel.findOne({ _id: id }, { _id: 1, name: 1, name_lower: 1 }).lean<NamedRecord>()
}
