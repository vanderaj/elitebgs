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

// The kinds of faction state (upstream #123), each with a theme colour for its chips (#222).
// The colours are contrast-checked in both themes (plugins/vuetify.test.ts).

export const STATE_CATEGORIES = [
  { key: 'conflict', label: 'Conflict', color: 'state-conflict' },
  { key: 'influence', label: 'Influence', color: 'state-influence' },
  { key: 'economic', label: 'Economic', color: 'state-economic' },
  { key: 'security', label: 'Security', color: 'state-security' },
  { key: 'events', label: 'Events', color: 'state-events' },
  { key: 'other', label: 'Other', color: 'state-other' },
] as const

export type StateCategory = (typeof STATE_CATEGORIES)[number]

const BY_KEY = Object.fromEntries(STATE_CATEGORIES.map((c) => [c.key, c])) as Record<
  StateCategory['key'],
  StateCategory
>

// State keys as the API sends them; anything not listed (a state new to the game) is Other
const CATEGORY_OF: Record<string, StateCategory['key']> = {
  war: 'conflict',
  civilwar: 'conflict',
  election: 'conflict',
  expansion: 'influence',
  retreat: 'influence',
  boom: 'economic',
  bust: 'economic',
  investment: 'economic',
  famine: 'economic',
  civilliberty: 'security',
  civilunrest: 'security',
  lockdown: 'security',
  pirateattack: 'security',
  terrorism: 'security',
  outbreak: 'events',
  blight: 'events',
  drought: 'events',
  infrastructurefailure: 'events',
  naturaldisaster: 'events',
  publicholiday: 'events',
}

export function stateCategory(state: string): StateCategory {
  return BY_KEY[CATEGORY_OF[state] ?? 'other']
}

/** Position of a state's category in STATE_CATEGORIES, for sorting chips by kind */
export function categoryOrder(state: string): number {
  return STATE_CATEGORIES.indexOf(stateCategory(state))
}
