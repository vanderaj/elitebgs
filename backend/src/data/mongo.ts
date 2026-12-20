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

// Helpers shared by the data modules. MongoDB-specific: the routes never see these.

import mongoose, { type Aggregate, type AggregatePaginateModel, type AggregatePaginateResult } from 'mongoose'

import { MAX_HISTORY } from '../modules/utilities/history_limit.ts'

/** A document from an aggregation, as the API returns it. */
export type ApiDoc = Record<string, unknown>

/** One page of an aggregation, with the API's labels: { docs, total, limit, page, pages, ... } */
export type ApiPage = AggregatePaginateResult<ApiDoc>

/** History in a request: the latest `count` entries, or those in a time window. */
export type HistoryWindow = { count: number } | { from: Date; to: Date }

// ObjectId is a class from Mongoose 7 (bson 5) on; it can't be called as a converter
export function toObjectId(id: string): mongoose.Types.ObjectId {
  return new mongoose.Types.ObjectId(id)
}

/** A filter value: one value matches by equality, several with $in. */
export function oneOrMany<T>(values: T[]): T | { $in: T[] } {
  return values.length === 1 ? (values[0] as T) : { $in: values }
}

/** The same, as an $elemMatch condition on an array of plain values. */
export function oneOrManyElement<T>(values: T[]): { $eq: T } | { $in: T[] } {
  return values.length === 1 ? { $eq: values[0] as T } : { $in: values }
}

// A request that takes longer than this is stopped
export const aggregateOptions = { maxTimeMS: 60000 }

const RECORDS_PER_PAGE = 10

/** Run an aggregate through mongoose-aggregate-paginate-v2, with the API's page labels. */
export async function paginate(
  model: AggregatePaginateModel<unknown>,
  aggregate: Aggregate<ApiDoc[]>,
  countAggregate: Aggregate<ApiDoc[]>,
  page: number | string,
): Promise<ApiPage> {
  aggregate.allowDiskUse(true)
  return model.aggregatePaginate<ApiDoc>(aggregate, {
    // The plugin reads the page number with parseInt, so a string from the query works too
    page: page as number,
    countQuery: countAggregate,
    limit: RECORDS_PER_PAGE,
    customLabels: {
      totalDocs: 'total',
      totalPages: 'pages',
    },
  })
}

// Faction history entries once carried every system the faction was in (`systems`), which
// made a large faction's entries megabytes each. The listener no longer writes the list and
// the migration 20261221-faction-history-left removes it; until a database is migrated, drop
// it as early as possible in the lookup, before any $group copies it.
export const dropSystemLists = { $project: { systems: 0 } }

// History in a time window comes oldest first (_id breaks ties). Without a sort the order was
// whatever MongoDB's plan produced, which differed between machines.
export const byTime = { $sort: { updated_at: 1, _id: 1 } } as const

// Stop a history lookup one entry past the API's limit: enough to know it was exceeded
export const capHistory = { $limit: MAX_HISTORY + 1 }
