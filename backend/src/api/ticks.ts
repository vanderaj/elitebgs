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

// GET /ticks: a time window in, the ticks in it out. Routes and the chart generator both call
// this, so images show exactly what the API serves.

import { type Tick, listTicks as findTicks } from '../data/ticks.ts'

import type { ApiQuery } from './query.ts'

const WEEK = 604800000

/** The ticks in the window `q` asks for (a week from timeMin, or up to timeMax), or the latest without one. */
export async function listTicks(q: ApiQuery): Promise<Tick[]> {
  const timeMin = q.timeMin === undefined ? undefined : Number(q.timeMin)
  const timeMax = q.timeMax === undefined ? undefined : Number(q.timeMax)
  let window: { from: Date; to: Date } | null = null
  if (timeMin !== undefined) window = { from: new Date(timeMin), to: new Date(timeMax ?? timeMin + WEEK) }
  else if (timeMax !== undefined) window = { from: new Date(timeMax - WEEK), to: new Date(timeMax) }
  return findTicks(window)
}
