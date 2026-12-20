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

// System queries for the public API and the website.

import lodash from 'lodash'

import type { NamedRecord } from './factions.ts'
import { SystemModel } from './models.ts'
import {
  type ApiDoc,
  type ApiPage,
  type HistoryWindow,
  aggregateOptions,
  byTime,
  capHistory,
  dropSystemLists,
  oneOrMany,
  oneOrManyElement,
  paginate,
  toObjectId,
} from './mongo.ts'

/** Lists match any of their values; names and symbols lowercase. Undefined means no filter. */
export interface SystemFilter {
  ids?: string[] | undefined
  names?: string[] | undefined
  nameBeginsWith?: string | undefined
  allegiances?: string[] | undefined
  governments?: string[] | undefined
  states?: string[] | undefined
  primaryEconomies?: string[] | undefined
  secondaryEconomies?: string[] | undefined
  securities?: string[] | undefined
  /** systems with any of these factions present */
  factionNames?: string[] | undefined
  /** the same by id (takes precedence over factionNames) */
  factionIds?: string[] | undefined
  /** and controlled by one of them */
  factionControl?: boolean
  /** systems near another */
  reference?: SystemReference | undefined
  /** systems where a present faction is in one of these states; likewise the next five, each on its own faction */
  activeStates?: string[] | undefined
  pendingStates?: string[] | undefined
  recoveringStates?: string[] | undefined
  /** one faction meets both bounds */
  influence?: { gt?: number; lt?: number } | undefined
  factionAllegiances?: string[] | undefined
  factionGovernments?: string[] | undefined
}

/** The reference system, by lowercase name or by id, and how far from it to look. */
export type SystemReference = ({ name: string } | { id: string }) & {
  /** in light years, on each axis (a cube) or as a sphere */
  distance: number
  /** the inner limit */
  distanceMin: number
  /** leave out the inner cube */
  excludeInner: boolean
  /** measure straight-line distance */
  sphere: boolean
}

export interface SystemPageOptions {
  history: HistoryWindow | null
  /** the present factions' history too */
  factionHistory: boolean
  /** each faction with its record */
  factionDetails: boolean
  /** without factions and conflicts */
  minimal: boolean
  page: number | string
}

/** Conditions for a coordinate cube of half-width `distance` around the reference system. */
function cube(distance: number): object[] {
  const conditions: object[] = []
  for (const axis of ['x', 'y', 'z']) {
    conditions.push(
      { $gt: [`$${axis}`, { $subtract: [`$referenceSystem.${axis}`, distance] }] },
      { $lt: [`$${axis}`, { $add: [`$referenceSystem.${axis}`, distance] }] },
    )
  }
  return conditions
}

/** All the present factions' values of one field in this system, as one list. */
function presentFactionsList(path: string): object {
  return {
    $reduce: {
      input: {
        $map: {
          input: '$faction_details',
          as: 'faction_info',
          in: {
            $map: {
              input: { $ifNull: [`$$faction_info.faction_presence.${path}`, []] },
              as: 'state_object',
              in: '$$state_object.state',
            },
          },
        },
      },
      initialValue: [],
      in: { $concatArrays: ['$$value', '$$this'] },
    },
  }
}

function hasFactionFilters(filter: SystemFilter): boolean {
  // Each is a list or an object when set, so set means present
  return [
    filter.activeStates,
    filter.pendingStates,
    filter.recoveringStates,
    filter.influence,
    filter.factionAllegiances,
    filter.factionGovernments,
  ].some((value) => value !== undefined)
}

/** One page of systems, with their history and faction details when asked for. */
export async function findSystemsPage(
  filter: SystemFilter,
  { history, factionHistory, factionDetails, minimal, page }: SystemPageOptions,
): Promise<ApiPage> {
  const query: Record<string, unknown> = {}
  if (filter.ids) query._id = oneOrMany(filter.ids.map(toObjectId))
  if (filter.names) query.name_lower = oneOrMany(filter.names)
  if (filter.allegiances) query.allegiance = oneOrMany(filter.allegiances)
  if (filter.governments) query.government = oneOrMany(filter.governments)
  if (filter.states) query.state = oneOrMany(filter.states)
  if (filter.primaryEconomies) query.primary_economy = oneOrMany(filter.primaryEconomies)
  if (filter.secondaryEconomies) query.secondary_economy = oneOrMany(filter.secondaryEconomies)
  if (filter.factionNames) query.factions = { $elemMatch: { name_lower: oneOrMany(filter.factionNames) } }
  if (filter.factionIds) {
    query.factions = { $elemMatch: { faction_id: oneOrMany(filter.factionIds.map(toObjectId)) } }
  }
  if (filter.factionControl) {
    if (filter.factionNames) query.controlling_minor_faction = oneOrMany(filter.factionNames)
    if (filter.factionIds) query.controlling_minor_faction_id = oneOrMany(filter.factionIds.map(toObjectId))
  }
  if (filter.securities) query.security = oneOrMany(filter.securities)
  if (filter.nameBeginsWith !== undefined) {
    query.name_lower = { $regex: new RegExp(`^${lodash.escapeRegExp(filter.nameBeginsWith)}`) }
  }

  const aggregate = SystemModel.aggregate<ApiDoc>().option(aggregateOptions)
  const countAggregate = SystemModel.aggregate<ApiDoc>().option(aggregateOptions)
  const reference = filter.reference
  if (reference) {
    const referenceMatch =
      'name' in reference ? { $eq: ['$name_lower', reference.name] } : { $eq: ['$_id', toObjectId(reference.id)] }
    const lookup = {
      from: 'ebgssystemv5',
      as: 'referenceSystem',
      pipeline: [{ $match: { $expr: referenceMatch } }],
    }
    const first = { referenceSystem: { $arrayElemAt: ['$referenceSystem', 0] } }
    aggregate.lookup(lookup).addFields(first)
    countAggregate.lookup(lookup).addFields(first)
    const within = cube(reference.distance)
    if (reference.excludeInner) within.push({ $not: { $and: cube(reference.distanceMin) } })
    query.$expr = { $and: within }
  }

  aggregate.match(query)
  countAggregate.match(query)

  if (reference) {
    const distance = {
      distanceFromReferenceSystem: {
        $sqrt: {
          $add: ['x', 'y', 'z'].map((axis) => ({ $pow: [{ $subtract: [`$${axis}`, `$referenceSystem.${axis}`] }, 2] })),
        },
      },
    }
    aggregate.addFields(distance)
    countAggregate.addFields(distance)
    if (reference.sphere) {
      const sphere = { distanceFromReferenceSystem: { $lte: reference.distance, $gte: reference.distanceMin } }
      aggregate.match(sphere)
      countAggregate.match(sphere)
    }
    aggregate.project({ referenceSystem: 0 }).sort({ distanceFromReferenceSystem: 1 })
  }

  if (history) {
    const matchConditions: unknown[] = [{ $eq: ['$system_id', '$$id'] }]
    const dropSystemIds = { $project: { system_id: 0, system_name: 0, system_name_lower: 0 } }
    const dropFactionHistoryIds = { $project: { system_id: 0, system: 0, system_lower: 0 } }
    if ('count' in history) {
      aggregate.lookup({
        from: 'ebgshistorysystemv5',
        as: 'history',
        let: { id: '$_id' },
        pipeline: [
          { $match: { $expr: { $and: matchConditions } } },
          dropSystemIds,
          // newest first, so count returns the latest entries
          { $sort: { updated_at: -1 } },
          { $limit: history.count },
        ],
      })
      if (factionHistory) {
        // The latest count entries of each faction
        aggregate.lookup({
          from: 'ebgshistoryfactionv5',
          as: 'faction_history',
          let: { id: '$_id' },
          pipeline: [
            { $match: { $expr: { $and: matchConditions } } },
            dropSystemLists,
            { $sort: { faction_id: 1.0, updated_at: -1.0 } },
            { $group: { _id: { faction_id: '$faction_id' }, docs: { $push: '$$ROOT' } } },
            { $project: { top: { $slice: ['$docs', history.count] } } },
            { $unwind: { path: '$top' } },
            { $replaceRoot: { newRoot: '$top' } },
            // $group does not keep order
            { $sort: { faction_id: 1, updated_at: -1 } },
            dropFactionHistoryIds,
            capHistory,
          ],
        })
      }
    } else {
      matchConditions.push({ $gte: ['$updated_at', history.from] }, { $lte: ['$updated_at', history.to] })
      aggregate.lookup({
        from: 'ebgshistorysystemv5',
        as: 'history',
        let: { id: '$_id' },
        pipeline: [{ $match: { $expr: { $and: matchConditions } } }, dropSystemIds, byTime, capHistory],
      })
      if (factionHistory) {
        aggregate.lookup({
          from: 'ebgshistoryfactionv5',
          as: 'faction_history',
          let: { id: '$_id' },
          pipeline: [
            { $match: { $expr: { $and: matchConditions } } },
            dropSystemLists,
            dropFactionHistoryIds,
            byTime,
            capHistory,
          ],
        })
      }
    }
  }

  const factionFilters = hasFactionFilters(filter)
  let detailsLookup = {} as Parameters<typeof aggregate.lookup>[0]
  let detailsAddFields: Record<string, unknown> = {}
  if (factionFilters || factionDetails) {
    detailsLookup = {
      from: 'ebgsfactionv5',
      as: 'faction_details',
      let: { faction_ids: { $map: { input: '$factions', in: '$$this.faction_id' } } },
      pipeline: [{ $match: { $expr: { $in: ['$_id', '$$faction_ids'] } } }],
    }
    detailsAddFields = {
      faction_details: {
        $map: {
          input: '$faction_details',
          as: 'faction_info',
          in: {
            $mergeObjects: [
              '$$faction_info',
              {
                // null when the faction's record does not list this system (the two records disagree)
                faction_presence: {
                  $ifNull: [
                    {
                      $arrayElemAt: [
                        {
                          $filter: {
                            input: '$$faction_info.faction_presence',
                            as: 'faction',
                            cond: { $eq: ['$$faction.system_id', '$_id'] },
                          },
                        },
                        0,
                      ],
                    },
                    null,
                  ],
                },
              },
            ],
          },
        },
      },
    }
    aggregate.lookup(detailsLookup).addFields(detailsAddFields)
  }

  if (factionFilters) {
    const metadata = {
      active_states: presentFactionsList('active_states'),
      pending_states: presentFactionsList('pending_states'),
      recovering_states: presentFactionsList('recovering_states'),
      influences: {
        $map: { input: '$faction_details', as: 'faction_info', in: '$$faction_info.faction_presence.influence' },
      },
      faction_allegiances: {
        $map: { input: '$faction_details', as: 'faction_info', in: '$$faction_info.allegiance' },
      },
      faction_governments: {
        $map: { input: '$faction_details', as: 'faction_info', in: '$$faction_info.government' },
      },
    }
    aggregate.addFields(metadata)
    countAggregate.lookup(detailsLookup).addFields(detailsAddFields).addFields(metadata)

    const metadataQuery: Record<string, unknown> = {}
    if (filter.activeStates) metadataQuery.active_states = { $elemMatch: oneOrManyElement(filter.activeStates) }
    if (filter.pendingStates) metadataQuery.pending_states = { $elemMatch: oneOrManyElement(filter.pendingStates) }
    if (filter.recoveringStates) {
      metadataQuery.recovering_states = { $elemMatch: oneOrManyElement(filter.recoveringStates) }
    }
    if (filter.influence) {
      // $elemMatch so that one faction meets both bounds
      const range: { $gt?: number; $lt?: number } = {}
      if (filter.influence.gt !== undefined) range.$gt = filter.influence.gt
      if (filter.influence.lt !== undefined) range.$lt = filter.influence.lt
      metadataQuery.influences = { $elemMatch: range }
    }
    if (filter.factionAllegiances) {
      metadataQuery.faction_allegiances = { $elemMatch: oneOrManyElement(filter.factionAllegiances) }
    }
    if (filter.factionGovernments) {
      metadataQuery.faction_governments = { $elemMatch: oneOrManyElement(filter.factionGovernments) }
    }
    aggregate.match(metadataQuery)
    countAggregate.match(metadataQuery)
    aggregate.project({
      active_states: 0,
      pending_states: 0,
      recovering_states: 0,
      influences: 0,
      faction_allegiances: 0,
      faction_governments: 0,
    })
  }

  const objectToMerge: Record<string, unknown> = {}
  if (factionDetails) {
    objectToMerge.faction_details = {
      $arrayElemAt: [
        {
          $filter: {
            input: '$faction_details',
            as: 'faction',
            cond: { $eq: ['$$faction._id', '$$faction_list.faction_id'] },
          },
        },
        0,
      ],
    }
  }
  aggregate.addFields({
    factions: {
      $map: {
        input: '$factions',
        as: 'faction_list',
        in: { $mergeObjects: ['$$faction_list', objectToMerge] },
      },
    },
  })
  if (minimal) aggregate.project({ factions: 0, conflicts: 0 })
  aggregate.project({ faction_details: 0 })

  return paginate(SystemModel, aggregate, countAggregate, page)
}

/** A system's id and name, or null when there is none with that id. */
export async function findSystemName(id: string): Promise<NamedRecord | null> {
  return SystemModel.findOne({ _id: id }, { _id: 1, name: 1, name_lower: 1 }).lean<NamedRecord>()
}
