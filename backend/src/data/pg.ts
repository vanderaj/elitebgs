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

// Helpers shared by the data modules: the API's page envelope, history windows, and turning
// rows into the documents the API returns. The routes never see SQL.

import { sql, type Expression, type SqlBool } from 'kysely'

import { toId, type RecordId } from '@elitebgs/db'

import { MAX_HISTORY } from '../modules/utilities/history_limit.ts'

/** A document as the API returns it. */
export type ApiDoc = Record<string, unknown>

/** One page of results, in the envelope the API has always used. */
export interface ApiPage {
  docs: ApiDoc[]
  total: number
  limit: number
  page: number
  pages: number
  pagingCounter: number
  hasPrevPage: boolean
  hasNextPage: boolean
  prevPage: number | null
  nextPage: number | null
}

/** History in a request: the latest `count` entries, or those in a time window. */
/**
 * The history asked for: the latest `count` entries, or a time window. With carryForward, a window
 * also starts with the last entry recorded before it, for each faction in each system (and each
 * system), so a chart's line starts at the window's start instead of at the first change in it.
 */
export type HistoryWindow = { count: number } | { from: Date; to: Date; carryForward?: boolean }

/** Results per page on every list endpoint, unless the request asks for another of PAGE_SIZES. */
export const PAGE_SIZE = 10

/** The page sizes a request may ask for (`limit`). */
export const PAGE_SIZES = [10, 25, 50] as const

/** The page size asked for, PAGE_SIZE when absent or not one of PAGE_SIZES. */
export function pageSize(limit: number | string | undefined): number {
  const n = typeof limit === 'number' ? limit : Number(limit)
  return (PAGE_SIZES as readonly number[]).includes(n) ? n : PAGE_SIZE
}

/** Stop a history query one entry past the API's limit: enough to know it was exceeded. */
export const HISTORY_CAP = MAX_HISTORY + 1

/** The page number asked for (the query validator allows only digits), 1 when unusable. */
export function pageNumber(page: number | string): number {
  const n = typeof page === 'number' ? page : Number.parseInt(page, 10)
  return Number.isInteger(n) && n >= 1 ? n : 1
}

/** The envelope for one page of `total` results, `limit` to a page. */
export function pageOf(docs: ApiDoc[], total: number, page: number, limit = PAGE_SIZE): ApiPage {
  const pages = Math.ceil(total / limit) || 1
  return {
    docs,
    total,
    limit,
    page,
    pages,
    pagingCounter: (page - 1) * limit + 1,
    hasPrevPage: page > 1,
    hasNextPage: page < pages,
    prevPage: page > 1 ? page - 1 : null,
    nextPage: page < pages ? page + 1 : null,
  }
}

/**
 * A row as an API document: without the listed columns, and without these optional ones
 * when they are null (they are absent from records that never had them, as they were in
 * MongoDB).
 */
export function toDoc(
  row: object,
  { drop = [], omitNull = [] }: { drop?: string[]; omitNull?: string[] } = {},
): ApiDoc {
  const doc: ApiDoc = {}
  for (const [key, value] of Object.entries(row)) {
    if (drop.includes(key)) continue
    if (value === null && omitNull.includes(key)) continue
    doc[key] = value
  }
  return doc
}

/** A bigint column (a decimal string) as a number, for values well inside 2^53 (population). */
export function toNumber(value: string | null): number | null {
  return value === null ? null : Number(value)
}

/** Station services as the API returns them. */
export function servicesOf(names: string[]): { name: string; name_lower: string }[] {
  return names.map((name) => ({ name, name_lower: name.toLowerCase() }))
}

/** Group rows by a key, keeping their order. */
export function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  for (const row of rows) {
    const k = key(row)
    const group = groups.get(k)
    if (group) group.push(row)
    else groups.set(k, [row])
  }
  return groups
}

/** A LIKE pattern for values beginning with prefix (%, _ and \ in it match only themselves). */
export function startsWith(prefix: string): string {
  return `${escapeLike(prefix)}%`
}

/** A LIKE pattern matching names that contain `text` anywhere (a trigram index serves it). */
export function containing(text: string): string {
  return `%${escapeLike(text)}%`
}

/** `text` with LIKE's wildcards (% and _) and its escape character taken literally. */
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, '\\$&')
}

/** Ids from a request as record ids of the kind `TId`, leaving out any that can't name a record. */
export function validIds<TId extends RecordId>(ids: string[]): TId[] {
  return ids.flatMap((id) => toId<TId>(id) ?? [])
}

/** Never true: a filter on ids none of which can exist (an invalid id can't be a query value). */
export const matchNothing: Expression<SqlBool> = sql<SqlBool>`false`
