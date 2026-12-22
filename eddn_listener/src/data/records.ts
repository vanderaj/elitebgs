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

// The records the journal reads and writes, as plain objects: what the data module
// (listener.ts) returns and takes. Ids are the branded 24-hex ids of @elitebgs/db. Most fields are optional because
// records start in a basic form (a system or faction first seen in a conflict, say) and fill
// in later; a missing value is left out, never null.

import type { FactionId, PowerplayConflictProgress, StationId, SystemId } from '@elitebgs/db'

export interface NameAlias {
  name: string
  name_lower: string
}

export interface SystemFactionRef {
  // null in rows copied from MongoDB where the faction was never matched
  faction_id: FactionId | null
  name: string
  name_lower: string
}

export interface SystemConflictSide {
  // null in rows copied from MongoDB where the faction was never matched
  faction_id: FactionId | null
  name: string
  name_lower: string
  station_id: StationId | null
  stake: string
  stake_lower: string
  days_won: number
}

export interface SystemConflict {
  type: string
  status: string
  faction1: SystemConflictSide
  faction2: SystemConflictSide
}

// Fields are `| undefined` where the listener copies a possibly missing message value in
export interface SystemRecord {
  _id: SystemId
  name: string
  name_lower: string
  name_aliases?: NameAlias[]
  x?: number
  y?: number
  z?: number
  system_address?: string
  population?: number
  government?: string
  allegiance?: string
  state?: string
  security?: string
  primary_economy?: string
  secondary_economy?: string | undefined
  controlling_minor_faction_cased?: string
  controlling_minor_faction?: string
  controlling_minor_faction_id?: FactionId | null
  factions?: SystemFactionRef[]
  conflicts?: SystemConflict[]
  updated_at?: Date
  // PowerPlay, current values only (null clears them: the system has left PowerPlay)
  controlling_power?: string | null
  powers?: string[]
  powerplay_state?: string | null
  powerplay_control_progress?: number | null
  powerplay_reinforcement?: number | null
  powerplay_undermining?: number | null
  powerplay_conflict_progress?: PowerplayConflictProgress[]
  powerplay_updated_at?: Date | null
}

/** A system's PowerPlay columns, all set together */
export type PowerplayValues = Required<
  Pick<
    SystemRecord,
    | 'controlling_power'
    | 'powers'
    | 'powerplay_state'
    | 'powerplay_control_progress'
    | 'powerplay_reinforcement'
    | 'powerplay_undermining'
    | 'powerplay_conflict_progress'
    | 'powerplay_updated_at'
  >
>

export interface SystemHistoryEntry {
  system_id: SystemId
  updated_at: Date
  updated_by: string
  population: number
  government: string
  allegiance: string
  state: string
  security: string
  controlling_minor_faction_cased: string
  controlling_minor_faction: string
  controlling_minor_faction_id: FactionId | null
  factions: SystemFactionRef[]
  conflicts: SystemConflict[]
}

export interface StateEntry {
  state: string
}

export interface TrendingStateEntry {
  state: string
  trend: number | undefined
}

export interface FactionConflict {
  type: string
  status: string
  opponent_name: string
  opponent_name_lower: string
  opponent_faction_id: FactionId
  station_id: StationId | null
  stake: string
  stake_lower: string
  days_won: number
}

/** A faction's state in one system. */
export interface FactionPresence {
  system_name: string
  system_name_lower: string
  system_id: SystemId
  state?: string
  influence?: number | undefined
  happiness?: string
  active_states?: StateEntry[]
  pending_states?: TrendingStateEntry[]
  recovering_states?: TrendingStateEntry[]
  conflicts?: FactionConflict[]
  updated_at?: Date
}

export interface FactionRecord {
  _id: FactionId
  name: string
  name_lower: string
  updated_at?: Date
  government?: string | undefined
  allegiance?: string | undefined
  faction_presence?: FactionPresence[]
}

export interface FactionHistoryEntry {
  faction_id: FactionId
  updated_at: Date
  updated_by: string
  system: string
  system_lower: string
  system_id: SystemId
  state: string
  influence: number | undefined
  happiness: string
  active_states: StateEntry[]
  pending_states: TrendingStateEntry[]
  recovering_states: TrendingStateEntry[]
  conflicts: FactionConflict[]
  /** Set on the entry written when the faction leaves the system */
  left?: true
}

export interface StationService {
  name: string
  name_lower: string
}

export interface StationEconomy {
  name: string
  proportion: number
}

export interface StationRecord {
  _id: StationId
  name: string
  name_lower: string
  name_aliases?: NameAlias[]
  market_id?: string
  type?: string
  system?: string
  system_lower?: string
  system_id?: SystemId
  updated_at?: Date
  government?: string
  economy?: string
  all_economies?: StationEconomy[]
  allegiance?: string
  state?: string
  distance_from_star?: number
  controlling_minor_faction_cased?: string
  controlling_minor_faction?: string
  controlling_minor_faction_id?: FactionId
  services?: StationService[]
}

export interface StationHistoryEntry {
  station_id: StationId
  updated_at: Date
  updated_by: string
  /** Unknown for a station only seen on approach so far */
  type: string | undefined
  government: string
  allegiance: string
  state: string
  controlling_minor_faction_cased: string
  controlling_minor_faction: string
  controlling_minor_faction_id: FactionId
  services: StationService[]
}

/** The message filter settings from the configs document. */
export interface ListenerConfig {
  blacklisted_software: string[]
  version_software: { name: string; version: string }[]
  whitelisted_software: string[]
  time_offset: number
}

/**
 * A station history entry as read back for comparison. The columns other than its keys may be
 * null in rows copied from MongoDB, so they may be missing here.
 */
export type StoredStationHistoryEntry = Pick<StationHistoryEntry, 'station_id' | 'updated_at'> &
  Partial<Omit<StationHistoryEntry, 'station_id' | 'updated_at'>> & { _id: string }

/** A system history entry as read back for comparison (see StoredStationHistoryEntry). */
export type StoredSystemHistoryEntry = Pick<SystemHistoryEntry, 'system_id' | 'updated_at' | 'factions' | 'conflicts'> &
  Partial<Omit<SystemHistoryEntry, 'system_id' | 'updated_at' | 'factions' | 'conflicts'>> & { _id: string }
