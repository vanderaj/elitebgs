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

// Comparing a message with what is stored: lists in any order, and recent history entries.
// History entries this recent are checked for a match before writing a new one: clients send
// cached data, which would otherwise add old states back into the history.

import lodash from 'lodash'

import type {
  FactionConflict,
  FactionPresence,
  StateEntry,
  StationService,
  StoredStationHistoryEntry,
  StoredSystemHistoryEntry,
  SystemConflict,
  SystemFactionRef,
  TrendingStateEntry,
} from '../data/records.ts'
import type { JumpMessage, MessageFaction, StationMessage } from '../eddn/messages.ts'

export const HISTORY_WINDOW_MS = 48 * 60 * 60 * 1000

/** The window of recent history to compare with, ending now. */
export function recentWindow(now: number): { from: Date; to: Date } {
  return { from: new Date(now - HISTORY_WINDOW_MS), to: new Date(now) }
}

/** Whether two lists hold the same entries, in any order. */
export function sameEntries(a: readonly object[] | undefined, b: readonly object[], key: string): boolean {
  return lodash.isEqual(lodash.sortBy(a, [key]), lodash.sortBy(b, [key]))
}

/** Whether the system data matches none of these history entries. */
export function differsFromSystemHistory(
  message: JumpMessage,
  history: readonly StoredSystemHistoryEntry[],
  factionArray: readonly SystemFactionRef[],
  conflictsArray: readonly SystemConflict[],
): boolean {
  return !history.some(
    (item) =>
      item.government === message.SystemGovernment.toLowerCase() &&
      item.allegiance === message.SystemAllegiance.toLowerCase() &&
      item.state === message.SystemFaction.FactionState.toLowerCase() &&
      item.security === message.SystemSecurity.toLowerCase() &&
      item.population === message.Population &&
      item.controlling_minor_faction === message.SystemFaction.Name.toLowerCase() &&
      Array.isArray(item.conflicts) &&
      sameEntries(item.conflicts, conflictsArray, 'faction1.name_lower') &&
      sameEntries(item.factions, factionArray, 'name_lower'),
  )
}

/** A faction's states in one system, in the stored form. */
export interface FactionStates {
  activeStates: StateEntry[]
  pendingStates: TrendingStateEntry[]
  recoveringStates: TrendingStateEntry[]
  conflicts: FactionConflict[]
  happiness: string
}

/** Whether a stored presence or history entry says the same as the message. */
export function sameFactionStates(
  stored: Pick<
    FactionPresence,
    'state' | 'influence' | 'happiness' | 'conflicts' | 'active_states' | 'pending_states' | 'recovering_states'
  >,
  messageFaction: MessageFaction,
  states: FactionStates,
): boolean {
  return (
    stored.state === messageFaction.FactionState.toLowerCase() &&
    stored.influence === messageFaction.Influence &&
    // The stored form ("none" when the message has none), so unchanged data matches
    stored.happiness === states.happiness &&
    Array.isArray(stored.conflicts) &&
    sameEntries(stored.conflicts, states.conflicts, 'opponent_name_lower') &&
    sameEntries(stored.active_states, states.activeStates, 'state') &&
    sameEntries(stored.pending_states, states.pendingStates, 'state') &&
    sameEntries(stored.recovering_states, states.recoveringStates, 'state')
  )
}

/** Whether the station data matches none of these history entries. */
export function differsFromStationHistory(
  message: StationMessage,
  type: string | undefined,
  history: readonly StoredStationHistoryEntry[],
  serviceArray: readonly StationService[],
): boolean {
  return !history.some(
    (item) =>
      item.government === message.StationGovernment.toLowerCase() &&
      item.allegiance === message.StationAllegiance.toLowerCase() &&
      item.state === message.StationFaction.FactionState.toLowerCase() &&
      item.controlling_minor_faction === message.StationFaction.Name.toLowerCase() &&
      item.type === type?.toLowerCase() &&
      sameEntries(item.services ?? [], serviceArray, 'name_lower'),
  )
}
