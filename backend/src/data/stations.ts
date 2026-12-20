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

// Station queries for the public API.

import lodash from 'lodash'

import { StationModel } from './models.ts'
import {
  type ApiDoc,
  type ApiPage,
  type HistoryWindow,
  aggregateOptions,
  byTime,
  oneOrMany,
  paginate,
  toObjectId,
} from './mongo.ts'

/** Lists match any of their values; names and symbols lowercase. Undefined means no filter. */
export interface StationFilter {
  ids?: string[] | undefined
  names?: string[] | undefined
  nameBeginsWith?: string | undefined
  types?: string[] | undefined
  /** system names */
  systems?: string[] | undefined
  systemIds?: string[] | undefined
  economies?: string[] | undefined
  allegiances?: string[] | undefined
  governments?: string[] | undefined
  states?: string[] | undefined
}

function stationQuery(filter: StationFilter): Record<string, unknown> {
  const query: Record<string, unknown> = {}
  if (filter.ids) query._id = oneOrMany(filter.ids.map(toObjectId))
  if (filter.names) query.name_lower = oneOrMany(filter.names)
  if (filter.types) query.type = oneOrMany(filter.types)
  if (filter.systems) query.system_lower = oneOrMany(filter.systems)
  if (filter.systemIds) query.system_id = oneOrMany(filter.systemIds.map(toObjectId))
  if (filter.economies) query.economy = oneOrMany(filter.economies)
  if (filter.allegiances) query.allegiance = oneOrMany(filter.allegiances)
  if (filter.governments) query.government = oneOrMany(filter.governments)
  if (filter.states) query.state = oneOrMany(filter.states)
  if (filter.nameBeginsWith !== undefined) {
    query.name_lower = { $regex: new RegExp(`^${lodash.escapeRegExp(filter.nameBeginsWith)}`) }
  }
  return query
}

/** One page of stations, with their history when asked for. */
export async function findStationsPage(
  filter: StationFilter,
  { history, page }: { history: HistoryWindow | null; page: number | string },
): Promise<ApiPage> {
  const query = stationQuery(filter)
  const aggregate = StationModel.aggregate<ApiDoc>().option(aggregateOptions)
  aggregate.match(query)
  const countAggregate = StationModel.aggregate<ApiDoc>().option(aggregateOptions)
  countAggregate.match(query)

  if (history) {
    const matchConditions: unknown[] = [{ $eq: ['$station_id', '$$id'] }]
    const dropIds = { $project: { station_id: 0, station_name: 0, station_name_lower: 0 } }
    if ('count' in history) {
      aggregate.lookup({
        from: 'ebgshistorystationv5',
        as: 'history',
        let: { id: '$_id' },
        pipeline: [
          { $match: { $expr: { $and: matchConditions } } },
          dropIds,
          // newest first, so count returns the latest entries
          { $sort: { updated_at: -1 } },
          { $limit: history.count },
        ],
      })
    } else {
      matchConditions.push({ $gte: ['$updated_at', history.from] }, { $lte: ['$updated_at', history.to] })
      aggregate.lookup({
        from: 'ebgshistorystationv5',
        as: 'history',
        let: { id: '$_id' },
        pipeline: [{ $match: { $expr: { $and: matchConditions } } }, dropIds, byTime],
      })
    }
  }

  return paginate(StationModel, aggregate, countAggregate, page)
}
