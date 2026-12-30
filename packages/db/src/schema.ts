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

// --- Record ids
//
// Every id is 24 lowercase hex characters, so a faction id passed where a system id belongs would
// type-check as a plain string. Each kind of record the services pass around gets its own branded
// type instead: mixing them is a compile error, and the brand costs nothing at run time. A string
// becomes an id only where it is known to be one: read from its column, or checked with toId().

declare const brand: unique symbol
/** `T` marked as a `TName`: a plain `T` doesn't convert to it without a check or a cast. */
export type Brand<T, TName extends string> = T & { readonly [brand]: TName }

export type FactionId = Brand<string, 'FactionId'>
export type SystemId = Brand<string, 'SystemId'>
export type StationId = Brand<string, 'StationId'>
export type InstallationId = Brand<string, 'InstallationId'>
/** A website user's record id (users._id), not their Discord id (users.id). */
export type UserId = Brand<string, 'UserId'>
/** A commander's change of an installation's owner (installation_owner_changes._id). */
export type OwnerChangeId = Brand<string, 'OwnerChangeId'>
/** Any of the branded record ids. */
export type RecordId = FactionId | SystemId | StationId | InstallationId | UserId | OwnerChangeId

// --- The shapes inside jsonb columns, as the API returns them

/** An earlier name of a renamed system or station. */
export interface NameAlias {
  name: string
  name_lower: string
}

/** A faction a system lists. */
export interface SystemFactionRef {
  faction_id: FactionId | null
  name: string
  name_lower: string
}

/** One side of a conflict as a system records it. */
export interface SystemConflictSide {
  faction_id: FactionId | null
  name: string
  name_lower: string
  station_id: StationId | null
  /** Set only when the stake is a known installation (not a station): see migration 0009 */
  installation_id?: InstallationId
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
  opponent_faction_id: FactionId | null
  station_id: StationId | null
  /** Set only when the stake is a known installation (not a station) */
  installation_id?: InstallationId
  stake: string
  stake_lower: string
  days_won: number
}

export interface StationEconomy {
  name: string
  proportion: number
}

/** A faction, system or station a website user monitors. */
export interface MonitoredItem<TId extends FactionId | SystemId | StationId = FactionId | SystemId | StationId> {
  id: TId
  name: string
  name_lower: string
}

/** A faction a website user monitors, with the systems of it they chose to hide. */
export interface MonitoredFaction extends MonitoredItem<FactionId> {
  hidden_systems?: SystemId[]
}

/** A faction a website user's squadron supports; one of them may be its primary faction. */
export interface SupportedFaction extends MonitoredItem<FactionId> {
  primary?: true
}

/** One power's progress towards acquiring an unoccupied system: 0.3 starts a conflict, 1 acquires it. */
export interface PowerplayConflictProgress {
  power: string
  progress: number
}

/** A minimum accepted version of an EDDN uploader. */
export interface SoftwareVersion {
  name: string
  version: string
}

// --- Tables

export interface SystemsTable {
  _id: Generated<SystemId>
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
  controlling_minor_faction_id: FactionId | null
  factions: JsonWithDefault<SystemFactionRef[]>
  conflicts: JsonWithDefault<SystemConflict[]>
  updated_at: Timestamp | null
  // PowerPlay, current values only (no history): see migration 0007
  controlling_power: string | null
  powers: Generated<string[]>
  /** exploited, fortified, stronghold or unoccupied */
  powerplay_state: string | null
  powerplay_control_progress: number | null
  powerplay_reinforcement: number | null
  powerplay_undermining: number | null
  powerplay_conflict_progress: JsonWithDefault<PowerplayConflictProgress[]>
  powerplay_updated_at: Timestamp | null
}

export interface SystemHistoryTable {
  _id: Id
  system_id: SystemId
  updated_at: Timestamp
  updated_by: string | null
  population: Int8 | null
  government: string | null
  allegiance: string | null
  state: string | null
  security: string | null
  controlling_minor_faction_cased: string | null
  controlling_minor_faction: string | null
  controlling_minor_faction_id: FactionId | null
  factions: JsonWithDefault<SystemFactionRef[]>
  conflicts: JsonWithDefault<SystemConflict[]>
}

export interface FactionsTable {
  _id: Generated<FactionId>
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
  faction_id: FactionId
  system_id: SystemId
  position: Int8WithDefault
  system_name: string | null
  system_name_lower: string | null
  updated_at: Timestamp | null
}

export interface FactionHistoryTable extends FactionStateColumns {
  _id: Id
  faction_id: FactionId
  system_id: SystemId
  system: string | null
  system_lower: string | null
  updated_at: Timestamp
  updated_by: string | null
  left: boolean | null
}

export interface StationsTable {
  _id: Generated<StationId>
  name: string
  name_lower: string
  name_aliases: JsonWithDefault<NameAlias[]>
  market_id: Int8
  type: string | null
  system: string | null
  system_lower: string | null
  system_id: SystemId | null
  government: string | null
  economy: string | null
  all_economies: JsonWithDefault<StationEconomy[]>
  allegiance: string | null
  state: string | null
  distance_from_star: number | null
  controlling_minor_faction_cased: string | null
  controlling_minor_faction: string | null
  controlling_minor_faction_id: FactionId | null
  services: Generated<string[]>
  updated_at: Timestamp | null
}

/** An installation: an orbital BGS asset without a market (migration 0009). */
export interface InstallationsTable {
  _id: Generated<InstallationId>
  name: string
  name_lower: string
  system_id: SystemId
  controlling_minor_faction_id: FactionId | null
  controlling_minor_faction_updated_at: Timestamp | null
  /** what reported the owner; null while there is none */
  controlling_minor_faction_source: OwnerSource | null
  /** 'signal' and 'conflict': how the listener has seen it */
  seen_in: Generated<string[]>
  first_seen: Timestamp
  last_seen: Timestamp
}

/** What reported an installation's owner: a conflict's stake (EDDN) or a logged-in commander. */
export type OwnerSource = 'conflict' | 'commander'

/** A commander's change of an installation's owner, kept so an administrator can revert it. */
export interface InstallationOwnerChangesTable {
  _id: Generated<OwnerChangeId>
  installation_id: InstallationId
  /** null once the account is deleted */
  user_id: UserId | null
  faction_id: FactionId
  previous_faction_id: FactionId | null
  previous_updated_at: Timestamp | null
  previous_source: OwnerSource | null
  /** set by the database (now()) when left out */
  changed_at: ColumnType<Date, Date | string | undefined, Date | string>
  reverted_at: Timestamp | null
  reverted_by: UserId | null
}

export interface StationHistoryTable {
  _id: Id
  station_id: StationId
  updated_at: Timestamp
  updated_by: string | null
  type: string | null
  government: string | null
  allegiance: string | null
  state: string | null
  controlling_minor_faction_cased: string | null
  controlling_minor_faction: string | null
  controlling_minor_faction_id: FactionId | null
  services: Generated<string[]>
}

/** A commodity by its symbol, the lower-case name EDDN sends (migration 0012). */
export interface CommoditiesTable {
  id: Generated<number>
  symbol: string
  /** from EDCD's FDevIDs; null for a symbol the listener added */
  name: string | null
  category: string | null
  rare: Generated<boolean>
}

/** A station's latest market, with the station's situation when it was seen. */
export interface MarketsTable {
  market_id: Int8
  updated_at: Timestamp
  prohibited: string[] | null
  controlling_minor_faction_id: FactionId | null
  owner_active_states: JsonWithDefault<ActiveState[]>
  owner_pending_states: JsonWithDefault<TrendingState[]>
  system_security: string | null
  system_government: string | null
  system_population: Int8 | null
}

/** One commodity of a market. A bracket is 0 to 3, or null when traded only for now. */
export interface MarketCommoditiesTable {
  market_id: Int8
  commodity_id: number
  buy_price: number
  sell_price: number
  mean_price: number
  stock: number
  stock_bracket: number | null
  demand: number
  demand_bracket: number | null
  status_flags: string[] | null
}

/** A module by its lower-case symbol (migration 0013), from FDevIDs outfitting.csv. */
export interface ModulesTable {
  id: Generated<number>
  symbol: string
  fdev_id: number | null
  /** hardpoint, utility, standard or internal; null for a symbol the listener added */
  category: string | null
  name: string | null
  mount: string | null
  guidance: string | null
  /** the ship a ship-specific module (armour) belongs to */
  ship: string | null
  /** FDevIDs' class: 1 to 8, or 0 for utility mounts */
  size: number | null
  rating: string | null
  entitlement: string | null
}

/** A ship by its lower-case symbol (migration 0013), from FDevIDs shipyard.csv. */
export interface ShipsTable {
  id: Generated<number>
  symbol: string
  fdev_id: number | null
  name: string | null
  entitlement: string | null
}

/** The station's situation when its outfitting or shipyard was seen, as markets keep it. */
interface StationSnapshotColumns {
  controlling_minor_faction_id: FactionId | null
  owner_active_states: JsonWithDefault<ActiveState[]>
  owner_pending_states: JsonWithDefault<TrendingState[]>
  system_security: string | null
  system_government: string | null
  system_population: Int8 | null
}

/** The modules a station sells, as last reported. */
export interface OutfittingTable extends StationSnapshotColumns {
  market_id: Int8
  updated_at: Timestamp
  module_ids: number[]
}

/** The ships a station sells, as last reported. */
export interface ShipyardsTable extends StationSnapshotColumns {
  market_id: Int8
  updated_at: Timestamp
  ship_ids: number[]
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
  _id: Generated<UserId>
  /** the Discord user id */
  id: string
  username: string | null
  avatar: string | null
  discriminator: string | null
  access: Generated<Access>
  factions: JsonWithDefault<MonitoredFaction[]>
  systems: JsonWithDefault<MonitoredItem<SystemId>[]>
  stations: JsonWithDefault<MonitoredItem<StationId>[]>
  /** the PowerPlay power the user has pledged to, or null (migration 0008) */
  power: string | null
  /** the factions the user's squadron supports, at most one primary (migration 0010) */
  supported_factions: JsonWithDefault<SupportedFaction[]>
  /** the factions the user's squadron works against (migration 0010) */
  enemy_factions: JsonWithDefault<MonitoredItem<FactionId>[]>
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
  installations: InstallationsTable
  installation_owner_changes: InstallationOwnerChangesTable
  commodities: CommoditiesTable
  markets: MarketsTable
  market_commodities: MarketCommoditiesTable
  modules: ModulesTable
  ships: ShipsTable
  outfitting: OutfittingTable
  shipyards: ShipyardsTable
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
export type InstallationRow = Selectable<InstallationsTable>
export type InstallationOwnerChangeRow = Selectable<InstallationOwnerChangesTable>
export type CommodityRow = Selectable<CommoditiesTable>
export type MarketRow = Selectable<MarketsTable>
export type MarketCommodityRow = Selectable<MarketCommoditiesTable>
export type ModuleRow = Selectable<ModulesTable>
export type ShipRow = Selectable<ShipsTable>
export type OutfittingRow = Selectable<OutfittingTable>
export type ShipyardRow = Selectable<ShipyardsTable>
export type TickRow = Selectable<TicksTable>
export type ConfigRow = Selectable<ConfigsTable>
export type UserRow = Selectable<UsersTable>
