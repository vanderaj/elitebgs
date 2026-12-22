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

// The kinds of faction state (upstream #123), each with a theme colour for its chips (#222) and
// an icon, so the kind doesn't rest on colour alone. The colours are contrast-checked in both
// themes (plugins/vuetify.test.ts).

import {
  mdiCalendarAlert,
  mdiCashMultiple,
  mdiDotsHorizontalCircleOutline,
  mdiFlagOutline,
  mdiShieldOutline,
  mdiSwordCross,
} from '@mdi/js'

export const STATE_CATEGORIES = [
  { key: 'conflict', label: 'Conflict', color: 'state-conflict', icon: mdiSwordCross },
  { key: 'influence', label: 'Influence', color: 'state-influence', icon: mdiFlagOutline },
  { key: 'economic', label: 'Economic', color: 'state-economic', icon: mdiCashMultiple },
  { key: 'security', label: 'Security', color: 'state-security', icon: mdiShieldOutline },
  { key: 'events', label: 'Events', color: 'state-events', icon: mdiCalendarAlert },
  { key: 'other', label: 'Other', color: 'state-other', icon: mdiDotsHorizontalCircleOutline },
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

export type StateCategoryKey = StateCategory['key']

/**
 * Whether the states include one of every kind asked for (the state key's filter): Economic and
 * Security finds a system with, say, a Boom and a Lockdown. No kinds asked for matches anything.
 */
export function hasStatesOfKinds(states: readonly { state: string }[], kinds: readonly StateCategoryKey[]): boolean {
  return kinds.every((kind) => states.some((s) => stateCategory(s.state).key === kind))
}

/**
 * A sort key for a list of states: the states in chip order (by kind, then name), so sorting a
 * table by a state column groups rows with the same states, and rows with none sort last.
 */
export function statesKey(states: readonly { state: string }[]): string {
  if (!states.length) return '\uffff'
  return states
    .map((s) => `${String(categoryOrder(s.state))}:${s.state}`)
    .sort()
    .join(',')
}
