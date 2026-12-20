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

// The parts of the public API's history records that the charts read. Structural types, so the
// website (generated API types) and the backend (plain JSON) can both pass their records in.

export interface StateEntry {
  state: string
  trend?: number
}

export interface StateSets {
  active_states?: StateEntry[]
  pending_states?: StateEntry[]
  recovering_states?: StateEntry[]
}

// /systems?factionHistory=true with a time window
export interface SystemHistory {
  // With factionDetails: when each faction present was last updated
  factions?: { name: string; faction_details?: { faction_presence?: { updated_at: string } } }[]
  // The system's own history: which factions were present at each update
  history?: { updated_at: string; factions?: { name_lower: string }[] }[]
  faction_history?: (StateSets & {
    faction_name: string
    updated_at: string
    influence: number
    state: string
    happiness?: string
    // The faction left the system at this update
    left?: boolean
  })[]
}

// /factions with a time window
export interface FactionHistory {
  faction_presence?: { system_name: string; updated_at: string }[]
  history?: (StateSets & {
    system: string
    updated_at: string
    influence: number
    state: string
    happiness?: string
    // The faction left this system at this update
    left?: boolean
  })[]
}

export interface Tick {
  time: string
}

export type StateKind = 'active' | 'pending' | 'recovering'
