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

// Reading the public API's query strings into the plain filters the data modules take.
// The OpenAPI validator has already checked each parameter's type and format.

import { BadRequestError } from '@elitebgs/service'
import lodash from 'lodash'

import { type HistoryWindow, PAGE_SIZE, pageSize } from '../data/pg.ts'

const WEEK = 604800000

/** A query parameter: a string, or a list when it is repeated. */
export type Param = string | string[] | undefined

/**
 * A public API query string. Express parses it without nesting, and the OpenAPI validator has
 * checked it before a route runs, so single-valued parameters are strings. A repeatable
 * parameter (id, name, ...) may still be a list: read those with optionalList or lowerList.
 */
export type ApiQuery = Record<string, string | undefined>

/** A parameter given once or repeated, as a list; undefined when absent or empty. */
export function optionalList(value: Param, transform: (v: string) => string = (v) => v): string[] | undefined {
  if (!value) return undefined
  return (Array.isArray(value) ? value : [value]).map((v) => transform(v))
}

/** The same, lowercased (names, symbols and states are stored lowercase). */
export function lowerList(value: Param): string[] | undefined {
  return optionalList(value, (v) => lodash.toLower(v))
}

/**
 * The prefix of a beginsWith search, lowercased; undefined when there is none. An empty
 * prefix counts when a page is asked for (listing everything, a page at a time).
 */
export function beginsWith(query: ApiQuery): string | undefined {
  if (query.beginsWith !== undefined && (query.beginsWith || query.page)) return query.beginsWith.toLowerCase()
  return undefined
}

/**
 * The history the request asks for: the latest `count` entries, a time window (a week
 * either side of a lone timeMin or timeMax), or null for none.
 */
export function historyWindow(query: ApiQuery): HistoryWindow | null {
  if (query.count) return { count: +query.count }
  // carryForward has no effect on `count`, which already ends with each system's latest entries
  const carry = query.carryForward === 'true' ? { carryForward: true } : {}
  if (query.timeMin && query.timeMax) {
    return { from: new Date(Number(query.timeMin)), to: new Date(Number(query.timeMax)), ...carry }
  }
  if (query.timeMin) {
    return { from: new Date(Number(query.timeMin)), to: new Date(+query.timeMin + WEEK), ...carry }
  }
  if (query.timeMax) {
    return { from: new Date(+query.timeMax - WEEK), to: new Date(Number(query.timeMax)), ...carry }
  }
  return null
}

/** The page asked for: the first when there is none (an empty value counts as none). */
export function pageOf(query: ApiQuery): number | string {
  return query.page === undefined || query.page === '' ? 1 : query.page
}

/**
 * The page size asked for (`limit`: 10, 25 or 50; the validator refuses others). A page larger
 * than 10 can't come with history or details, which would multiply what one request costs.
 */
export function pageLimit(query: ApiQuery, { heavy }: { heavy: boolean }): number {
  const limit = pageSize(query.limit)
  if (limit > PAGE_SIZE && heavy) {
    throw new BadRequestError(`limit above ${String(PAGE_SIZE)} cannot work with history or details`)
  }
  return limit
}

/** Whether any filter in the object is set: a list query must have at least one. */
export function hasFilter(filter: object): boolean {
  return Object.values(filter).some((value) => value !== undefined)
}
