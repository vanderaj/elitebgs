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

// The collections the backend reads, and the website's users. The listener holds a copy of
// the BGS models (eddn_listener/src/data/models.ts); keep the two in step until phase 3
// merges them. Only the data modules use these.
//
// (The old runSettersOnQuery option is gone: Mongoose has ignored it since version 5 and runs
// setters such as lowercase on queries anyway.)

import mongoose, { type AggregatePaginateModel, type PaginateModel, type Types } from 'mongoose'
import mongooseAggregatePaginate from 'mongoose-aggregate-paginate-v2'
import mongoosePaginate from 'mongoose-paginate-v2'

const { ObjectId } = mongoose.Schema.Types

// --- Systems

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
systemSchema.plugin(mongooseAggregatePaginate)
export const SystemModel = mongoose.model<unknown, AggregatePaginateModel<unknown>>('ebgsSystemV5', systemSchema)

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
factionSchema.plugin(mongooseAggregatePaginate)
export const FactionModel = mongoose.model<unknown, AggregatePaginateModel<unknown>>('ebgsFactionV5', factionSchema)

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
stationSchema.plugin(mongooseAggregatePaginate)
export const StationModel = mongoose.model<unknown, AggregatePaginateModel<unknown>>('ebgsStationV5', stationSchema)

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

// --- Ticks

const tickSchema = new mongoose.Schema({
  // One document per tick: tick_listener upserts on time
  time: { type: Date, index: { unique: true } },
  updated_at: Date,
})
export const TickModel = mongoose.model('tickTimesV4', tickSchema)

// --- Website users

export const ACCESS = ['NORMAL', 'BANNED', 'ADMIN'] as const
export type Access = (typeof ACCESS)[number]

/** A faction, system or station a user monitors. */
export interface MonitoredItem {
  id: Types.ObjectId
  name: string
  name_lower: string
}

/** A website account, signed in with Discord. */
export interface UserRecord {
  _id: Types.ObjectId
  /** The Discord user id */
  id: string
  username: string
  avatar?: string | null
  discriminator: string
  access: Access
  factions: MonitoredItem[]
  systems: MonitoredItem[]
  stations: MonitoredItem[]
}

const monitoredList = [
  {
    _id: false,
    id: { type: ObjectId, index: true },
    name: String,
    name_lower: String,
  },
]

const userSchema = new mongoose.Schema<UserRecord>({
  id: String,
  username: String,
  avatar: String,
  discriminator: String,
  access: { type: String, enum: ACCESS, uppercase: true },
  factions: monitoredList,
  systems: monitoredList,
  stations: monitoredList,
})
userSchema.plugin(mongoosePaginate)
export const UserModel = mongoose.model<UserRecord, PaginateModel<UserRecord>>('ebgsUsers', userSchema)
