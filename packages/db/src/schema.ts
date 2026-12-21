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

// The tables as Kysely sees them (migrations/*.sql creates them). Each column's type says
// what a query returns and what an insert or update accepts:
//
// - Generated<T>: the database fills it in (ids, defaults); inserts may leave it out.
// - Json<T>, JsonWithDefault<T>: a jsonb column (the second with a default). pg would turn a JS array into a PostgreSQL array, not JSON, so
//   values are written as JSON text (json() in json.ts) and read back as T.
// - Int8: bigint columns come back as decimal strings (pg's default, and safe: system
//   addresses can pass 2^53). Population is converted where it is read.
// - Timestamp: timestamptz, read as a Date.

import type { ColumnType, Generated, Insertable, Selectable, Updateable } from 'kysely'

export type Timestamp = ColumnType<Date, Date | string, Date | string>
export type Json<T> = ColumnType<T, string, string>
/** A jsonb column with a default ('[]'): inserts may leave it out. */
export type JsonWithDefault<T> = ColumnType<T, string | undefined, string>
export type Int8 = ColumnType<string, string | number | bigint, string | number | bigint>
/** A bigint column the database fills in when an insert leaves it out. */
type Int8WithDefault = ColumnType<string, string | number | bigint | undefined, string | number | bigint>
type Id = Generated<string>

// --- The shapes inside jsonb columns, as the API returns them

/** An earlier name of a renamed system or station. */
export interface NameAlias {
  name: string
  name_lower: string
}

/** A faction a system lists. */
export interface SystemFactionRef {
  faction_id: string | null
  name: string
  name_lower: string
}

/** One side of a conflict as a system records it. */
export interface SystemConflictSide {
  faction_id: string | null
  name: string
  name_lower: string
  station_id: string | null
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

export interface ActiveState {
  state: string
}

export interface TrendingState {
  state: string
  trend: number
}

/** A conflict as one of its factions records it. */
export interface FactionConflict {
  type: string
  status: string
  opponent_name: string
  opponent_name_lower: string
  opponent_faction_id: string | null
  station_id: string | null
  stake: string
  stake_lower: string
  days_won: number
}

export interface StationEconomy {
  name: string
  proportion: number
}

/** A faction, system or station a website user monitors. */
export interface MonitoredItem {
  id: string
  name: string
  name_lower: string
}

/** A minimum accepted version of an EDDN uploader. */
export interface SoftwareVersion {
  name: string
  version: string
}

// --- Tables

export interface SystemsTable {
  _id: Id
  name: string
  name_lower: string
  name_aliases: JsonWithDefault<NameAlias[]>
  x: number | null
  y: number | null
  z: number | null
  system_address: Int8
  population: Int8 | null
  government: string | null
  allegiance: string | null
  state: string | null
  security: string | null
  primary_economy: string | null
  secondary_economy: string | null
  needs_permit: boolean | null
  reserve_type: string | null
  controlling_minor_faction_cased: string | null
  controlling_minor_faction: string | null
  controlling_minor_faction_id: string | null
  factions: JsonWithDefault<SystemFactionRef[]>
  conflicts: JsonWithDefault<SystemConflict[]>
  updated_at: Timestamp | null
}

export interface SystemHistoryTable {
  _id: Id
  system_id: string
  updated_at: Timestamp
  updated_by: string | null
  population: Int8 | null
  government: string | null
  allegiance: string | null
  state: string | null
  security: string | null
  controlling_minor_faction_cased: string | null
  controlling_minor_faction: string | null
  controlling_minor_faction_id: string | null
  factions: JsonWithDefault<SystemFactionRef[]>
  conflicts: JsonWithDefault<SystemConflict[]>
}

export interface FactionsTable {
  _id: Id
  name: string
  name_lower: string
  government: string | null
  allegiance: string | null
  home_system_name: string | null
  is_player_faction: boolean | null
  updated_at: Timestamp | null
}

/** A faction's influence and states in one system. */
interface FactionStateColumns {
  state: string | null
  influence: number | null
  happiness: string | null
  active_states: JsonWithDefault<ActiveState[]>
  pending_states: JsonWithDefault<TrendingState[]>
  recovering_states: JsonWithDefault<TrendingState[]>
  conflicts: JsonWithDefault<FactionConflict[]>
}

export interface FactionPresenceTable extends FactionStateColumns {
  faction_id: string
  system_id: string
  position: Int8WithDefault
  system_name: string | null
  system_name_lower: string | null
  updated_at: Timestamp | null
}

export interface FactionHistoryTable extends FactionStateColumns {
  _id: Id
  faction_id: string
  system_id: string
  system: string | null
  system_lower: string | null
  updated_at: Timestamp
  updated_by: string | null
  left: boolean | null
}

export interface StationsTable {
  _id: Id
  name: string
  name_lower: string
  name_aliases: JsonWithDefault<NameAlias[]>
  market_id: Int8
  type: string | null
  system: string | null
  system_lower: string | null
  system_id: string | null
  government: string | null
  economy: string | null
  all_economies: JsonWithDefault<StationEconomy[]>
  allegiance: string | null
  state: string | null
  distance_from_star: number | null
  controlling_minor_faction_cased: string | null
  controlling_minor_faction: string | null
  controlling_minor_faction_id: string | null
  services: Generated<string[]>
  updated_at: Timestamp | null
}

export interface StationHistoryTable {
  _id: Id
  station_id: string
  updated_at: Timestamp
  updated_by: string | null
  type: string | null
  government: string | null
  allegiance: string | null
  state: string | null
  controlling_minor_faction_cased: string | null
  controlling_minor_faction: string | null
  controlling_minor_faction_id: string | null
  services: Generated<string[]>
}

export interface TicksTable {
  _id: Id
  time: Timestamp
  updated_at: Timestamp | null
}

export interface ConfigsTable {
  _id: Id
  singleton: Generated<boolean>
  guild_id: string | null
  admin_channel_id: string | null
  user_role_id: string | null
  blacklisted_software: Generated<string[]>
  version_software: JsonWithDefault<SoftwareVersion[]>
  whitelisted_software: Generated<string[]>
  time_offset: Int8WithDefault
}

export const ACCESS = ['NORMAL', 'BANNED', 'ADMIN'] as const
export type Access = (typeof ACCESS)[number]

export interface UsersTable {
  _id: Id
  /** the Discord user id */
  id: string
  username: string | null
  avatar: string | null
  discriminator: string | null
  access: Generated<Access>
  factions: JsonWithDefault<MonitoredItem[]>
  systems: JsonWithDefault<MonitoredItem[]>
  stations: JsonWithDefault<MonitoredItem[]>
}

export interface SessionsTable {
  sid: string
  sess: ColumnType<Record<string, unknown>, string, string>
  expire: Timestamp
}

export interface SchemaMigrationsTable {
  name: string
  applied_at: Generated<Timestamp>
}

export interface Database {
  systems: SystemsTable
  system_history: SystemHistoryTable
  factions: FactionsTable
  faction_presence: FactionPresenceTable
  faction_history: FactionHistoryTable
  stations: StationsTable
  station_history: StationHistoryTable
  ticks: TicksTable
  configs: ConfigsTable
  users: UsersTable
  sessions: SessionsTable
  schema_migrations: SchemaMigrationsTable
}

// Row types: what a select of every column returns, what an insert and an update take
export type SystemRow = Selectable<SystemsTable>
export type NewSystem = Insertable<SystemsTable>
export type SystemUpdate = Updateable<SystemsTable>
export type SystemHistoryRow = Selectable<SystemHistoryTable>
export type FactionRow = Selectable<FactionsTable>
export type FactionPresenceRow = Selectable<FactionPresenceTable>
export type FactionHistoryRow = Selectable<FactionHistoryTable>
export type StationRow = Selectable<StationsTable>
export type StationHistoryRow = Selectable<StationHistoryTable>
export type TickRow = Selectable<TicksTable>
export type ConfigRow = Selectable<ConfigsTable>
export type UserRow = Selectable<UsersTable>
