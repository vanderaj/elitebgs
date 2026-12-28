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

// Every database read and write the listener makes. The journal calls these and nothing
// else, so a change of database touches this module only.
//
// The journal works with plain records (records.ts). This module turns them into rows and
// back, and does what Mongoose's schemas used to: lowercase the fields that are stored in
// lower case (states, governments, the *_lower names...), leave out values that are
// undefined (an update never clears a field by omission), and drop fields a table doesn't
// have. Every query runs through queryRunner(), so inside inTransaction() it joins the open
// transaction: a message's master records and history commit together or not at all.

import { sql, type Insertable, type Updateable } from 'kysely'

import type { FactionId, InstallationRow, OwnerSource, StationId, SystemId } from '@elitebgs/db'

import {
  getConfig,
  inTransaction as runInTransaction,
  json,
  queryRunner,
  type Database,
  type FactionPresenceRow,
  type FactionRow,
  type StationRow,
  type SystemRow,
} from '@elitebgs/db'

import { db } from '../db.ts'
import type {
  FactionConflict,
  FactionHistoryEntry,
  FactionPresence,
  FactionRecord,
  ListenerConfig,
  StationHistoryEntry,
  StoredStationHistoryEntry,
  StoredSystemHistoryEntry,
  PowerplayValues,
  StationRecord,
  SystemConflict,
  SystemFactionRef,
  SystemHistoryEntry,
  SystemRecord,
  TrendingStateEntry,
} from './records.ts'

/** Fields to write: any subset of a record's fields, missing values included. */
export type RecordUpdate<T> = { [K in keyof T]?: T[K] | undefined }

type WithId<T> = T & { _id: string }

const q = () => queryRunner(db)

/** Run fn in a transaction (joined by every query here); retried when it loses an insert race. */
async function inTransaction<T>(fn: () => Promise<T>): Promise<T> {
  return runInTransaction(db, fn)
}

// --- Converting between records and rows

const lower = (value: string | undefined | null): string | undefined => value?.toLowerCase() ?? undefined

/** The keys of T whose values can be null. */
type NullableKeys<T> = { [K in keyof T]-?: null extends T[K] ? K : never }[keyof T]

/**
 * T with its nullable columns optional and never null; the NOT NULL columns stay required, so
 * the record types' required fields are still checked.
 */
type WithoutNulls<T> = { [K in Exclude<keyof T, NullableKeys<T>>]: T[K] } & {
  [K in NullableKeys<T>]?: Exclude<T[K], null>
}

/** The row without its null columns: records leave a missing value out. */
function withoutNulls<T extends object>(row: T): WithoutNulls<T> {
  // Object.fromEntries can't carry the mapped type; the filter is what makes it true
  return Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null)) as WithoutNulls<T>
}

/** Only the given columns that have a value, so an update leaves the others alone. */
function pick(record: object, columns: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const column of columns) {
    const value = (record as Record<string, unknown>)[column]
    if (value !== undefined) out[column] = value
  }
  return out
}

const lowerFactionRefs = (refs: SystemFactionRef[]): SystemFactionRef[] =>
  refs.map((ref) => ({ ...ref, name_lower: ref.name_lower.toLowerCase() }))

const lowerSystemConflicts = (conflicts: SystemConflict[]): SystemConflict[] =>
  conflicts.map((conflict) => ({
    ...conflict,
    type: conflict.type.toLowerCase(),
    status: conflict.status.toLowerCase(),
    faction1: {
      ...conflict.faction1,
      name_lower: conflict.faction1.name_lower.toLowerCase(),
      stake_lower: conflict.faction1.stake_lower.toLowerCase(),
    },
    faction2: {
      ...conflict.faction2,
      name_lower: conflict.faction2.name_lower.toLowerCase(),
      stake_lower: conflict.faction2.stake_lower.toLowerCase(),
    },
  }))

const lowerFactionConflicts = (conflicts: FactionConflict[]): FactionConflict[] =>
  conflicts.map((conflict) => ({
    ...conflict,
    type: conflict.type.toLowerCase(),
    status: conflict.status.toLowerCase(),
    opponent_name_lower: conflict.opponent_name_lower.toLowerCase(),
    stake_lower: conflict.stake_lower.toLowerCase(),
  }))

const lowerStates = <T extends { state: string }>(states: T[]): T[] =>
  states.map((s) => ({ ...s, state: s.state.toLowerCase() }))

const SYSTEM_COLUMNS = [
  'name',
  'name_lower',
  'name_aliases',
  'x',
  'y',
  'z',
  'system_address',
  'population',
  'government',
  'allegiance',
  'state',
  'security',
  'primary_economy',
  'secondary_economy',
  'needs_permit',
  'reserve_type',
  'controlling_minor_faction_cased',
  'controlling_minor_faction',
  'controlling_minor_faction_id',
  'factions',
  'conflicts',
  'updated_at',
  'controlling_power',
  'powers',
  'powerplay_state',
  'powerplay_control_progress',
  'powerplay_reinforcement',
  'powerplay_undermining',
  'powerplay_conflict_progress',
  'powerplay_updated_at',
] as const

function systemValues(system: RecordUpdate<SystemRecord> & { reserve_type?: string }): Updateable<Database['systems']> {
  const values = pick(
    {
      ...system,
      name_lower: lower(system.name_lower),
      government: lower(system.government),
      allegiance: lower(system.allegiance),
      state: lower(system.state),
      security: lower(system.security),
      primary_economy: lower(system.primary_economy),
      secondary_economy: lower(system.secondary_economy),
      reserve_type: lower(system.reserve_type),
      controlling_minor_faction: lower(system.controlling_minor_faction),
      name_aliases: system.name_aliases && json(system.name_aliases),
      factions: system.factions && json(lowerFactionRefs(system.factions)),
      conflicts: system.conflicts && json(lowerSystemConflicts(system.conflicts)),
      powerplay_state: system.powerplay_state === null ? null : lower(system.powerplay_state),
      powerplay_conflict_progress: system.powerplay_conflict_progress && json(system.powerplay_conflict_progress),
    },
    SYSTEM_COLUMNS,
  )
  return values
}

function toSystem(row: SystemRow): SystemRecord {
  const { population, ...rest } = withoutNulls(row)
  return { ...rest, ...(population === undefined ? {} : { population: Number(population) }) } satisfies SystemRecord
}

const FACTION_COLUMNS = [
  'name',
  'name_lower',
  'government',
  'allegiance',
  'home_system_name',
  'is_player_faction',
  'updated_at',
] as const

function factionValues(
  faction: RecordUpdate<FactionRecord> & { home_system_name?: string },
): Updateable<Database['factions']> {
  return pick(
    {
      ...faction,
      name_lower: lower(faction.name_lower),
      government: lower(faction.government),
      allegiance: lower(faction.allegiance),
      home_system_name: lower(faction.home_system_name),
    },
    FACTION_COLUMNS,
  )
}

const toFaction = (row: FactionRow): FactionRecord => withoutNulls(row)

/** A faction's states in one system, in full: a presence replaces every state column. */
function stateValues(entry: Omit<FactionPresence, 'system_name' | 'system_name_lower' | 'system_id'>) {
  return {
    state: lower(entry.state) ?? null,
    influence: entry.influence ?? null,
    happiness: lower(entry.happiness) ?? null,
    active_states: json(lowerStates(entry.active_states ?? [])),
    pending_states: json(lowerStates<TrendingStateEntry>(entry.pending_states ?? [])),
    recovering_states: json(lowerStates<TrendingStateEntry>(entry.recovering_states ?? [])),
    conflicts: json(lowerFactionConflicts(entry.conflicts ?? [])),
  }
}

const toPresence = (row: FactionPresenceRow): FactionPresence => {
  const { faction_id: _faction, position: _position, ...rest } = withoutNulls(row)
  return rest as FactionPresence
}

const STATION_COLUMNS = [
  'name',
  'name_lower',
  'name_aliases',
  'market_id',
  'type',
  'system',
  'system_lower',
  'system_id',
  'government',
  'economy',
  'all_economies',
  'allegiance',
  'state',
  'distance_from_star',
  'controlling_minor_faction_cased',
  'controlling_minor_faction',
  'controlling_minor_faction_id',
  'services',
  'updated_at',
] as const

function stationValues(station: RecordUpdate<StationRecord>): Updateable<Database['stations']> {
  return pick(
    {
      ...station,
      name_lower: lower(station.name_lower),
      type: lower(station.type),
      system_lower: lower(station.system_lower),
      government: lower(station.government),
      economy: lower(station.economy),
      allegiance: lower(station.allegiance),
      state: lower(station.state),
      controlling_minor_faction: lower(station.controlling_minor_faction),
      name_aliases: station.name_aliases && json(station.name_aliases),
      all_economies:
        station.all_economies &&
        json(station.all_economies.map((economy) => ({ ...economy, name: economy.name.toLowerCase() }))),
      // Stored as names; the lower-case form is derived when read
      services: station.services?.map((service) => service.name),
    },
    STATION_COLUMNS,
  )
}

const servicesOf = (names: string[]) => names.map((name) => ({ name, name_lower: name.toLowerCase() }))

function toStation(row: StationRow): StationRecord {
  const station = withoutNulls(row)
  return { ...station, services: servicesOf(station.services) } satisfies StationRecord
}

// --- Settings

/** The message filter settings. Throws when the configs row is missing. */
async function getListenerConfig(): Promise<ListenerConfig> {
  const config = await getConfig(q())
  return {
    blacklisted_software: config.blacklisted_software,
    version_software: config.version_software.map((software) => ({
      name: software.name,
      version: software.version,
    })),
    whitelisted_software: config.whitelisted_software,
    time_offset: Number(config.time_offset),
  }
}

// --- Systems

async function findSystemByAddress(systemAddress: string): Promise<SystemRecord | null> {
  const row = await q().selectFrom('systems').selectAll().where('system_address', '=', systemAddress).executeTakeFirst()
  return row ? toSystem(row) : null
}

/** When the system was last updated, or null for an unknown system (Spansh importer). */
async function systemUpdatedAt(systemAddress: string): Promise<Date | null> {
  const row = await q()
    .selectFrom('systems')
    .select('updated_at')
    .where('system_address', '=', systemAddress)
    .executeTakeFirst()
  return row?.updated_at ?? null
}

/**
 * Create or update the system with this address, and return it as stored. When two
 * messages create the same system at once, the second insert fails on the unique address
 * and inTransaction runs the message again, which then finds the record.
 */
async function saveSystem(systemAddress: string, system: RecordUpdate<SystemRecord>): Promise<SystemRecord> {
  const values = { ...systemValues(system), system_address: systemAddress }
  const updated = await q()
    .updateTable('systems')
    .set(values)
    .where('system_address', '=', systemAddress)
    .returningAll()
    .executeTakeFirst()
  if (updated) return toSystem(updated)
  const inserted = await q()
    .insertInto('systems')
    .values(values as Insertable<Database['systems']>)
    .returningAll()
    .executeTakeFirstOrThrow()
  return toSystem(inserted)
}

/**
 * Set a system's PowerPlay columns, unless it has newer PowerPlay values (Spansh importer's
 * --powerplay-only). Answers whether the system was updated; false also for an unknown system.
 */
async function fillPowerplay(systemAddress: string, values: PowerplayValues): Promise<boolean> {
  const { powerplay_updated_at: time } = values
  const result = await q()
    .updateTable('systems')
    .set(systemValues(values))
    .where('system_address', '=', systemAddress)
    .where((eb) =>
      eb.or([eb('powerplay_updated_at', 'is', null), ...(time ? [eb('powerplay_updated_at', '<', time)] : [])]),
    )
    .executeTakeFirst()
  return result.numUpdatedRows > 0n
}

/** The system's history entries recorded between from and to, newest first. */
async function systemHistoryBetween(systemId: SystemId, from: Date, to: Date): Promise<StoredSystemHistoryEntry[]> {
  const rows = await q()
    .selectFrom('system_history')
    .selectAll()
    .where('system_id', '=', systemId)
    .where('updated_at', '>=', from)
    .where('updated_at', '<=', to)
    .orderBy('updated_at', 'desc')
    .execute()
  return rows.map((row) => {
    const { population, ...rest } = withoutNulls(row)
    return {
      ...rest,
      ...(population === undefined ? {} : { population: Number(population) }),
    } satisfies StoredSystemHistoryEntry
  })
}

async function insertSystemHistory(entry: SystemHistoryEntry): Promise<void> {
  await q()
    .insertInto('system_history')
    .values({
      system_id: entry.system_id,
      updated_at: entry.updated_at,
      updated_by: entry.updated_by,
      population: entry.population,
      government: entry.government.toLowerCase(),
      allegiance: entry.allegiance.toLowerCase(),
      state: entry.state.toLowerCase(),
      security: entry.security.toLowerCase(),
      controlling_minor_faction_cased: entry.controlling_minor_faction_cased,
      controlling_minor_faction: entry.controlling_minor_faction.toLowerCase(),
      controlling_minor_faction_id: entry.controlling_minor_faction_id,
      factions: json(lowerFactionRefs(entry.factions)),
      conflicts: json(lowerSystemConflicts(entry.conflicts)),
    })
    .execute()
}

// --- Factions

async function findFactionByName(nameLower: string): Promise<FactionRecord | null> {
  const row = await q()
    .selectFrom('factions')
    .selectAll()
    .where('name_lower', '=', nameLower.toLowerCase())
    .executeTakeFirst()
  return row ? toFaction(row) : null
}

/**
 * A faction with its presence in this system only (faction_presence holds that one entry,
 * or none). Large factions are present in thousands of systems, and the journal needs only
 * this one.
 */
async function findFactionForSystem(nameLower: string, systemId: SystemId): Promise<FactionRecord | null> {
  const faction = await findFactionByName(nameLower)
  if (!faction) return null
  const presences = await q()
    .selectFrom('faction_presence')
    .selectAll()
    .where('faction_id', '=', faction._id)
    .where('system_id', '=', systemId)
    .execute()
  return { ...faction, faction_presence: presences.map(toPresence) }
}

/** The factions with a presence in this system: ids and names only. */
async function listFactionsPresentIn(
  systemId: SystemId,
): Promise<Pick<FactionRecord, '_id' | 'name' | 'name_lower'>[]> {
  return q()
    .selectFrom('faction_presence as p')
    .innerJoin('factions as f', 'f._id', 'p.faction_id')
    .select(['f._id', 'f.name', 'f.name_lower'])
    .where('p.system_id', '=', systemId)
    .orderBy('p.position')
    .execute()
}

/** Create or update the faction with this name, and return it as stored. */
async function saveFaction(nameLower: string, faction: RecordUpdate<FactionRecord>): Promise<FactionRecord> {
  const key = nameLower.toLowerCase()
  const values = { ...factionValues(faction), name_lower: key }
  const updated = await q()
    .updateTable('factions')
    .set(values)
    .where('name_lower', '=', key)
    .returningAll()
    .executeTakeFirst()
  if (updated) return toFaction(updated)
  const inserted = await q()
    .insertInto('factions')
    .values(values as Insertable<Database['factions']>)
    .returningAll()
    .executeTakeFirstOrThrow()
  return toFaction(inserted)
}

/**
 * Replace the faction's presence in this system (exists), or add it after its others, and
 * set the faction's updated_at when given. Only this one row is written.
 */
async function setFactionPresence(
  nameLower: string,
  presence: FactionPresence,
  options: { exists: boolean; updatedAt?: Date },
): Promise<void> {
  const faction = await q()
    .selectFrom('factions')
    .select('_id')
    .where('name_lower', '=', nameLower.toLowerCase())
    .executeTakeFirst()
  if (!faction) return
  const values = {
    system_name: presence.system_name,
    system_name_lower: presence.system_name_lower.toLowerCase(),
    ...stateValues(presence),
    updated_at: presence.updated_at ?? null,
  }
  if (options.exists) {
    await q()
      .updateTable('faction_presence')
      .set(values)
      .where('faction_id', '=', faction._id)
      .where('system_id', '=', presence.system_id)
      .execute()
  } else {
    await q()
      .insertInto('faction_presence')
      .values({ faction_id: faction._id, system_id: presence.system_id, ...values })
      .onConflict((oc) => oc.columns(['faction_id', 'system_id']).doUpdateSet(values))
      .execute()
  }
  if (options.updatedAt) {
    await q().updateTable('factions').set({ updated_at: options.updatedAt }).where('_id', '=', faction._id).execute()
  }
}

/** The faction has left this system. */
async function removeFactionPresence(nameLower: string, systemNameLower: string, updatedAt: Date): Promise<void> {
  const faction = await q()
    .updateTable('factions')
    .set({ updated_at: updatedAt })
    .where('name_lower', '=', nameLower.toLowerCase())
    .returning('_id')
    .executeTakeFirst()
  if (!faction) return
  await q()
    .deleteFrom('faction_presence')
    .where('faction_id', '=', faction._id)
    .where('system_name_lower', '=', systemNameLower.toLowerCase())
    .execute()
}

/** The faction's history entries in this system recorded between from and to, newest first. */
async function factionHistoryBetween(
  factionId: FactionId,
  systemId: SystemId,
  from: Date,
  to: Date,
): Promise<WithId<FactionHistoryEntry>[]> {
  const rows = await q()
    .selectFrom('faction_history')
    .selectAll()
    .where('faction_id', '=', factionId)
    .where('system_id', '=', systemId)
    .where('updated_at', '>=', from)
    .where('updated_at', '<=', to)
    .orderBy('updated_at', 'desc')
    .execute()
  return rows.map((row) => withoutNulls(row) as unknown as WithId<FactionHistoryEntry>)
}

async function insertFactionHistory(entry: FactionHistoryEntry): Promise<void> {
  await q()
    .insertInto('faction_history')
    .values({
      faction_id: entry.faction_id,
      system_id: entry.system_id,
      system: entry.system,
      system_lower: entry.system_lower.toLowerCase(),
      updated_at: entry.updated_at,
      updated_by: entry.updated_by,
      ...stateValues(entry),
      left: entry.left ?? null,
    })
    .execute()
}

// --- Stations

async function findStationByMarketId(marketId: string): Promise<StationRecord | null> {
  const row = await q().selectFrom('stations').selectAll().where('market_id', '=', marketId).executeTakeFirst()
  return row ? toStation(row) : null
}

/** When the station was last updated, or null for an unknown station (Spansh importer). */
async function stationUpdatedAt(marketId: string): Promise<Date | null> {
  const row = await q().selectFrom('stations').select('updated_at').where('market_id', '=', marketId).executeTakeFirst()
  return row?.updated_at ?? null
}

/** The stations in this system with any of these names. */
async function findStationsInSystem(systemId: SystemId, namesLower: string[]): Promise<StationRecord[]> {
  if (namesLower.length === 0) return []
  const rows = await q()
    .selectFrom('stations')
    .selectAll()
    .where('system_id', '=', systemId)
    .where(
      'name_lower',
      'in',
      namesLower.map((name) => name.toLowerCase()),
    )
    .execute()
  return rows.map(toStation)
}

/** The installations of this system with these names. */
async function findInstallationsInSystem(systemId: SystemId, namesLower: string[]): Promise<InstallationRow[]> {
  if (namesLower.length === 0) return []
  return q()
    .selectFrom('installations')
    .selectAll()
    .where('system_id', '=', systemId)
    .where(
      'name_lower',
      'in',
      namesLower.map((name) => name.toLowerCase()),
    )
    .execute()
}

/** One sighting of an installation: from a signal, or as a conflict's stake (with its side as owner). */
export interface InstallationSighting {
  systemId: SystemId
  name: string
  seenIn: 'signal' | 'conflict'
  /** The message's time */
  time: string
  owner?: FactionId
}

/**
 * Record a sighting: create the installation, or add to how it has been seen and widen the
 * first and last seen times. An owner replaces the stored one only when the message is newer
 * than the one that set it, so an old conflict never undoes a newer owner, whether a conflict
 * or a commander on the website reported that one.
 */
async function sightInstallation(sighting: InstallationSighting): Promise<InstallationRow> {
  const owner = sighting.owner ?? null
  return q()
    .insertInto('installations')
    .values({
      name: sighting.name,
      name_lower: sighting.name.toLowerCase(),
      system_id: sighting.systemId,
      controlling_minor_faction_id: owner,
      controlling_minor_faction_updated_at: owner ? sighting.time : null,
      controlling_minor_faction_source: owner ? 'conflict' : null,
      seen_in: [sighting.seenIn],
      first_seen: sighting.time,
      last_seen: sighting.time,
    })
    .onConflict((oc) =>
      oc.columns(['system_id', 'name_lower']).doUpdateSet((eb) => {
        const newerOwner = sql<boolean>`${eb.ref('excluded.controlling_minor_faction_id')} IS NOT NULL AND (installations.controlling_minor_faction_updated_at IS NULL OR ${eb.ref('excluded.controlling_minor_faction_updated_at')} > installations.controlling_minor_faction_updated_at)`
        return {
          seen_in: sql<
            string[]
          >`ARRAY(SELECT DISTINCT unnest(installations.seen_in || ${eb.ref('excluded.seen_in')}) ORDER BY 1)`,
          first_seen: sql<Date>`least(installations.first_seen, ${eb.ref('excluded.first_seen')})`,
          last_seen: sql<Date>`greatest(installations.last_seen, ${eb.ref('excluded.last_seen')})`,
          controlling_minor_faction_id: sql<FactionId | null>`CASE WHEN ${newerOwner} THEN ${eb.ref('excluded.controlling_minor_faction_id')} ELSE installations.controlling_minor_faction_id END`,
          controlling_minor_faction_updated_at: sql<Date | null>`CASE WHEN ${newerOwner} THEN ${eb.ref('excluded.controlling_minor_faction_updated_at')} ELSE installations.controlling_minor_faction_updated_at END`,
          // A newer conflict replaces a commander's report as well as an older conflict's
          controlling_minor_faction_source: sql<OwnerSource | null>`CASE WHEN ${newerOwner} THEN 'conflict' ELSE installations.controlling_minor_faction_source END`,
        }
      }),
    )
    .returningAll()
    .executeTakeFirstOrThrow()
}

/** Create or update the station with this market id, and return it as stored. */
async function saveStation(marketId: string, station: RecordUpdate<StationRecord>): Promise<StationRecord> {
  const values = { ...stationValues(station), market_id: marketId }
  const updated = await q()
    .updateTable('stations')
    .set(values)
    .where('market_id', '=', marketId)
    .returningAll()
    .executeTakeFirst()
  if (updated) return toStation(updated)
  const inserted = await q()
    .insertInto('stations')
    .values(values as Insertable<Database['stations']>)
    .returningAll()
    .executeTakeFirstOrThrow()
  return toStation(inserted)
}

/** The station's history entries recorded between from and to, newest first. */
async function stationHistoryBetween(stationId: StationId, from: Date, to: Date): Promise<StoredStationHistoryEntry[]> {
  const rows = await q()
    .selectFrom('station_history')
    .selectAll()
    .where('station_id', '=', stationId)
    .where('updated_at', '>=', from)
    .where('updated_at', '<=', to)
    .orderBy('updated_at', 'desc')
    .execute()
  return rows.map((row) => {
    const entry = withoutNulls(row)
    return { ...entry, services: servicesOf(entry.services) } satisfies StoredStationHistoryEntry
  })
}

async function insertStationHistory(entry: StationHistoryEntry): Promise<void> {
  await q()
    .insertInto('station_history')
    .values({
      station_id: entry.station_id,
      updated_at: entry.updated_at,
      updated_by: entry.updated_by,
      type: entry.type?.toLowerCase() ?? null,
      government: entry.government.toLowerCase(),
      allegiance: entry.allegiance.toLowerCase(),
      state: entry.state.toLowerCase(),
      controlling_minor_faction_cased: entry.controlling_minor_faction_cased,
      controlling_minor_faction: entry.controlling_minor_faction.toLowerCase(),
      controlling_minor_faction_id: entry.controlling_minor_faction_id,
      services: entry.services.map((service) => service.name),
    })
    .execute()
}

/**
 * The listener's database access as one object, so the journal can be given another (a
 * test that makes a write fail, or another database).
 */
export const listenerData = Object.freeze({
  inTransaction,
  getListenerConfig,
  findSystemByAddress,
  systemUpdatedAt,
  saveSystem,
  fillPowerplay,
  systemHistoryBetween,
  insertSystemHistory,
  findFactionByName,
  findFactionForSystem,
  listFactionsPresentIn,
  saveFaction,
  setFactionPresence,
  removeFactionPresence,
  factionHistoryBetween,
  insertFactionHistory,
  findStationByMarketId,
  stationUpdatedAt,
  findStationsInSystem,
  findInstallationsInSystem,
  sightInstallation,
  saveStation,
  stationHistoryBetween,
  insertStationHistory,
})

export type ListenerData = typeof listenerData
