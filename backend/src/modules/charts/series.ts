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

// Which series a chart image shows, and the names it shows them with. Kept apart from the
// route so tests can use them without loading the database.

import type * as charts from '../../../../shared/charts/index.ts'
import { topSeries } from '../../../../shared/charts/series.ts'
import { FDevIDs } from '../../fdevids.ts'

// A faction in 1,000+ systems would get a line or row for each: unreadable, and big enough to
// break the renderer. Images show the systems (or factions) with the highest latest influence.
export const MAX_SERIES = 50

const nameOf = (kind: string) => (value: string) => FDevIDs[kind]?.[value]?.name ?? value

/** Display names for timeline values, shared with the chart data tests. */
export function labelFor(chart: charts.TimelineKind): (value: string) => string {
  return nameOf(chart === 'happiness' ? 'happiness' : 'state')
}

/** Keep the records of the MAX_SERIES keys (systems or factions) with the highest latest influence. */
export function limitSeries<T extends { updated_at: string; influence: number; left?: boolean }>(
  records: T[],
  keyOf: (record: T) => string,
): { records: T[]; total: number; shown: number } {
  return topSeries(records, keyOf, MAX_SERIES)
}

/**
 * Where a state timeline ends: a state still held at the last sample lasts until the end of the
 * window asked for (upstream issue #150), or until now when the window runs on past it.
 */
export function timelineEnd(timeMax: string | undefined, now: number): number {
  const end = timeMax === undefined ? Number.NaN : Number(timeMax)
  return Number.isFinite(end) ? Math.min(end, now) : now
}
