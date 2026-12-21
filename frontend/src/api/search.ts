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

// The home page's search: systems, factions and stations whose names match, in one go. Each
// kind is a first page (10) and its total, from the same list endpoints the search pages use.

import { api, docsOf, type Faction, nameSearch, type Station, type System } from './client'

/** The fewest characters the home page searches with: one letter matches thousands of names */
export const QUICK_SEARCH_MIN = 2

export interface SearchGroup<T> {
  docs: T[]
  total: number
}

export interface QuickResults {
  systems: SearchGroup<System>
  factions: SearchGroup<Faction>
  stations: SearchGroup<Station>
}

/** The API's per-client rate limit was reached (429) */
export class RateLimitedError extends Error {
  constructor() {
    super('Too many requests')
    this.name = 'RateLimitedError'
  }
}

function group<T>(result: { data?: { docs?: unknown; total: number }; response: Response }): SearchGroup<T> {
  if (result.response.status === 429) throw new RateLimitedError()
  if (!result.data) throw new Error(`Search failed with ${String(result.response.status)}`)
  return { docs: docsOf<T>(result.data), total: result.data.total }
}

/**
 * Systems, factions and stations matching `text`: the start of the name for short text, anywhere
 * in it from 3 characters. Factions and systems leave out their nested lists (`minimal`): a
 * large faction is present in over 1,500 systems.
 */
export async function quickSearch(text: string, { signal }: { signal?: AbortSignal } = {}): Promise<QuickResults> {
  const name = nameSearch(text)
  const [systems, factions, stations] = await Promise.all([
    api.GET('/ebgs/v6/systems', { params: { query: { ...name, minimal: true } }, signal }),
    api.GET('/ebgs/v6/factions', { params: { query: { ...name, minimal: true } }, signal }),
    api.GET('/ebgs/v6/stations', { params: { query: name }, signal }),
  ])
  return {
    systems: group<System>(systems),
    factions: group<Faction>(factions),
    stations: group<Station>(stations),
  }
}
