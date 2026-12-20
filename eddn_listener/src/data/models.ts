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

// The collections the listener writes, and their indexes. The backend holds a copy of these
// models (backend/src/data/models.ts); keep the two in step until phase 3 merges them.
//
// (The old runSettersOnQuery option is gone: Mongoose has ignored it since version 5 and runs
// setters such as lowercase on queries anyway.)
//
// The record types describe documents as stored. Most fields are optional because records
// start in a basic form (a system or faction first seen in a conflict, say) and fill in later.

import mongoose, { type Types } from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

export interface NameAlias {
  name: string
  name_lower: string
}

// --- Systems

export interface SystemFactionRef {
  faction_id: Types.ObjectId
  name: string
  name_lower: string
}

export interface SystemConflictSide {
  faction_id: Types.ObjectId
  name: string
  name_lower: string
  station_id: Types.ObjectId | null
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
  _id: Types.ObjectId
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
  controlling_minor_faction_id?: Types.ObjectId | null
  factions?: SystemFactionRef[]
  conflicts?: SystemConflict[]
  updated_at?: Date
}

export interface SystemHistoryEntry {
  system_id: Types.ObjectId
  system_name: string
  system_name_lower: string
  updated_at: Date
  updated_by: string
  population: number
  government: string
  allegiance: string
  state: string
  security: string
  controlling_minor_faction_cased: string
  controlling_minor_faction: string
  controlling_minor_faction_id: Types.ObjectId | null
  factions: SystemFactionRef[]
  conflicts: SystemConflict[]
}

const systemConflictSide = {
  faction_id: { type: ObjectId, index: true },
  name: String,
  name_lower: { type: String, lowercase: true },
  station_id: { type: ObjectId, index: true },
  stake: String,
  stake_lower: { type: String, lowercase: true },
  days_won: Number,
}

const systemFactionsAndConflicts = {
  factions: [
    {
      _id: false,
      faction_id: { type: ObjectId, index: true },
      name: String,
      name_lower: { type: String, lowercase: true },
    },
  ],
  conflicts: [
    {
      _id: false,
      type: { type: String, lowercase: true },
      status: { type: String, lowercase: true },
      faction1: systemConflictSide,
      faction2: systemConflictSide,
    },
  ],
}

const systemSchema = new mongoose.Schema({
  name: String,
  name_lower: { type: String, lowercase: true, index: true },
  name_aliases: [{ _id: false, name: String, name_lower: String }],
  x: Number,
  y: Number,
  z: Number,
  // One record per system: concurrent writers must not create two
  system_address: { type: String, index: true, unique: true },
  population: Number,
  government: { type: String, lowercase: true, index: true },
  allegiance: { type: String, lowercase: true, index: true },
  state: { type: String, lowercase: true, index: true },
  security: { type: String, lowercase: true, index: true },
  primary_economy: { type: String, lowercase: true, index: true },
  secondary_economy: { type: String, lowercase: true, index: true },
  needs_permit: Boolean, // Not in Journal
  reserve_type: { type: String, lowercase: true }, // Not in Journal
  controlling_minor_faction_cased: String,
  controlling_minor_faction: { type: String, lowercase: true, index: true },
  controlling_minor_faction_id: { type: ObjectId, index: true },
  ...systemFactionsAndConflicts,
  updated_at: { type: Date, index: true },
})
export const SystemModel = mongoose.model('ebgsSystemV5', systemSchema)

const systemHistorySchema = new mongoose.Schema({
  system_id: { type: ObjectId, index: true },
  system_name: String,
  system_name_lower: { type: String, lowercase: true },
  updated_at: { type: Date, index: true },
  updated_by: String,
  population: Number,
  government: { type: String, lowercase: true },
  allegiance: { type: String, lowercase: true },
  state: { type: String, lowercase: true },
  security: { type: String, lowercase: true },
  controlling_minor_faction_cased: String,
  controlling_minor_faction: { type: String, lowercase: true },
  controlling_minor_faction_id: { type: ObjectId, index: true },
  ...systemFactionsAndConflicts,
})
// A system's history in a time window (the listener's duplicate check, the API's lookups)
systemHistorySchema.index({ system_id: 1, updated_at: 1 })
export const SystemHistoryModel = mongoose.model('ebgsHistorySystemV5', systemHistorySchema)

// --- Factions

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
  opponent_faction_id: Types.ObjectId
  station_id: Types.ObjectId | null
  stake: string
  stake_lower: string
  days_won: number
}

/** A faction's state in one system. */
export interface FactionPresence {
  system_name: string
  system_name_lower: string
  system_id: Types.ObjectId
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
  _id: Types.ObjectId
  name: string
  name_lower: string
  updated_at?: Date
  government?: string | undefined
  allegiance?: string | undefined
  faction_presence?: FactionPresence[]
}

export interface FactionHistoryEntry {
  faction_id: Types.ObjectId
  faction_name: string
  faction_name_lower: string
  updated_at: Date
  updated_by: string
  system: string
  system_lower: string
  system_id: Types.ObjectId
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

const factionStatesAndConflicts = {
  state: { type: String, lowercase: true },
  influence: Number,
  happiness: { type: String, lowercase: true },
  active_states: [{ _id: false, state: { type: String, lowercase: true } }],
  pending_states: [{ _id: false, state: { type: String, lowercase: true }, trend: Number }],
  recovering_states: [{ _id: false, state: { type: String, lowercase: true }, trend: Number }],
  conflicts: [
    {
      _id: false,
      type: { type: String, lowercase: true },
      status: { type: String, lowercase: true },
      opponent_name: String,
      opponent_name_lower: { type: String, lowercase: true },
      opponent_faction_id: { type: ObjectId, index: true },
      station_id: { type: ObjectId, index: true },
      stake: String,
      stake_lower: { type: String, lowercase: true },
      days_won: Number,
    },
  ],
}

const factionSchema = new mongoose.Schema({
  name: String,
  // One record per faction name: concurrent writers must not create two
  name_lower: { type: String, lowercase: true, index: true, unique: true },
  updated_at: { type: Date, index: true },
  government: { type: String, lowercase: true, index: true },
  allegiance: { type: String, lowercase: true, index: true },
  home_system_name: { type: String, lowercase: true }, // Not in Journal
  is_player_faction: Boolean, // Not in Journal
  faction_presence: [
    {
      _id: false,
      system_name: String,
      system_name_lower: { type: String, lowercase: true },
      system_id: { type: ObjectId, index: true },
      ...factionStatesAndConflicts,
      updated_at: { type: Date, index: true },
    },
  ],
})
export const FactionModel = mongoose.model('ebgsFactionV5', factionSchema)

const factionHistorySchema = new mongoose.Schema({
  faction_id: { type: ObjectId, index: true },
  faction_name: String,
  faction_name_lower: { type: String, lowercase: true },
  updated_at: { type: Date, index: true },
  updated_by: String,
  system: String,
  system_lower: { type: String, lowercase: true },
  system_id: { type: ObjectId, index: true },
  ...factionStatesAndConflicts,
  // A faction that leaves a system gets one last entry there: influence 0, state none, no
  // states, and left: true. (Entries used to carry every system the faction was in, which
  // made up 99% of this collection; the left entries replace that.)
  left: Boolean,
})
// A faction's history in a time window: what the API's history lookups ask for
factionHistorySchema.index({ faction_id: 1, updated_at: 1 })
export const FactionHistoryModel = mongoose.model('ebgsHistoryFactionV5', factionHistorySchema)

// --- Stations

export interface StationService {
  name: string
  name_lower: string
}

export interface StationEconomy {
  name: string
  proportion: number
}

export interface StationRecord {
  _id: Types.ObjectId
  name: string
  name_lower: string
  name_aliases?: NameAlias[]
  market_id?: string
  type?: string
  system?: string
  system_lower?: string
  system_id?: Types.ObjectId
  updated_at?: Date
  government?: string
  economy?: string
  all_economies?: StationEconomy[]
  allegiance?: string
  state?: string
  distance_from_star?: number
  controlling_minor_faction_cased?: string
  controlling_minor_faction?: string
  controlling_minor_faction_id?: Types.ObjectId
  services?: StationService[]
}

export interface StationHistoryEntry {
  station_id: Types.ObjectId
  station_name: string
  station_name_lower: string
  updated_at: Date
  updated_by: string
  type: string
  government: string
  allegiance: string
  state: string
  controlling_minor_faction_cased: string
  controlling_minor_faction: string
  controlling_minor_faction_id: Types.ObjectId
  services: StationService[]
}

const stationServices = [{ _id: false, name: String, name_lower: { type: String, lowercase: true } }]

const stationSchema = new mongoose.Schema({
  name: String,
  name_lower: { type: String, lowercase: true, index: true },
  name_aliases: [{ _id: false, name: String, name_lower: String }],
  // One record per station: concurrent writers must not create two
  market_id: { type: String, index: true, unique: true },
  type: { type: String, lowercase: true, index: true },
  system: String,
  system_lower: { type: String, lowercase: true, index: true },
  system_id: { type: ObjectId, index: true },
  updated_at: { type: Date, index: true },
  government: { type: String, lowercase: true, index: true },
  economy: { type: String, lowercase: true, index: true },
  all_economies: [{ _id: false, name: { type: String, lowercase: true }, proportion: Number }],
  allegiance: { type: String, lowercase: true, index: true },
  state: { type: String, lowercase: true, index: true },
  distance_from_star: Number,
  controlling_minor_faction_cased: String,
  controlling_minor_faction: { type: String, lowercase: true, index: true },
  controlling_minor_faction_id: { type: ObjectId, index: true },
  services: stationServices,
})
export const StationModel = mongoose.model('ebgsStationV5', stationSchema)

const stationHistorySchema = new mongoose.Schema({
  station_id: { type: ObjectId, index: true },
  station_name: String,
  station_name_lower: { type: String, lowercase: true },
  updated_at: { type: Date, index: true },
  updated_by: String,
  type: { type: String, lowercase: true, index: true },
  government: { type: String, lowercase: true },
  allegiance: { type: String, lowercase: true },
  state: { type: String, lowercase: true },
  controlling_minor_faction_cased: String,
  controlling_minor_faction: { type: String, lowercase: true },
  controlling_minor_faction_id: { type: ObjectId, index: true },
  services: stationServices,
})
export const StationHistoryModel = mongoose.model('ebgsHistoryStationV5', stationHistorySchema)

// --- Settings

/** The message filter settings from the configs document. */
export interface ListenerConfig {
  blacklisted_software: string[]
  version_software: { name: string; version: string }[]
  whitelisted_software: string[]
  time_offset: number
}

const configSchema = new mongoose.Schema({
  guild_id: String,
  admin_channel_id: String,
  user_role_id: String,
  blacklisted_software: [String],
  version_software: [{ name: String, version: String }],
  whitelisted_software: [String],
  time_offset: Number,
})
export const ConfigModel = mongoose.model('configs', configSchema)

/** Every model, for creating their indexes (tests, a fresh database). */
export const allModels = [
  SystemModel,
  SystemHistoryModel,
  FactionModel,
  FactionHistoryModel,
  StationModel,
  StationHistoryModel,
  ConfigModel,
] as const
