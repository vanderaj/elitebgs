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

import mongoose, { type Types } from 'mongoose'

import {
  ConfigModel,
  FactionHistoryModel,
  FactionModel,
  StationHistoryModel,
  StationModel,
  SystemHistoryModel,
  SystemModel,
  type FactionHistoryEntry,
  type FactionPresence,
  type FactionRecord,
  type ListenerConfig,
  type StationHistoryEntry,
  type StationRecord,
  type SystemHistoryEntry,
  type SystemRecord,
} from './models.ts'

/** Fields to write: any subset of a record's fields, missing values included. */
export type RecordUpdate<T> = { [K in keyof T]?: T[K] | undefined }

type WithId<T> = T & { _id: Types.ObjectId }

/**
 * Run fn in a transaction: every query inside it joins (transactionAsyncLocalStorage, set in
 * db.ts). Messages are processed concurrently, so two of them can try to create the same new
 * system, faction or station; the unique indexes make the second fail with a duplicate key
 * error, and a retry then finds the record the first created.
 */
async function inTransaction<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await mongoose.connection.transaction(fn)
    } catch (err) {
      const duplicateKey = typeof err === 'object' && err !== null && 'code' in err && err.code === 11000
      if (!duplicateKey || attempt >= attempts) throw err
    }
  }
}

/** The message filter settings. Throws when the configs document is missing. */
async function getListenerConfig(): Promise<ListenerConfig> {
  const config = await ConfigModel.findOne({}).lean()
  if (!config) throw new Error('The configs document is missing')
  return {
    blacklisted_software: config.blacklisted_software,
    version_software: config.version_software.map((software) => ({
      name: software.name ?? '',
      version: software.version ?? '',
    })),
    whitelisted_software: config.whitelisted_software,
    time_offset: config.time_offset ?? 0,
  }
}

// --- Systems

async function findSystemByAddress(systemAddress: string): Promise<SystemRecord | null> {
  return SystemModel.findOne({ system_address: systemAddress }).lean<SystemRecord>()
}

/** When the system was last updated, or null for an unknown system (Spansh importer). */
async function systemUpdatedAt(systemAddress: string): Promise<Date | null> {
  const system = await SystemModel.findOne({ system_address: systemAddress }, { updated_at: 1 }).lean<SystemRecord>()
  return system?.updated_at ?? null
}

/** Create or update the system with this address, and return it as stored. */
async function saveSystem(systemAddress: string, system: RecordUpdate<SystemRecord>): Promise<SystemRecord> {
  // An upsert returning the document after it always returns one
  return SystemModel.findOneAndUpdate({ system_address: systemAddress }, system, {
    upsert: true,
    runValidators: true,
    returnDocument: 'after',
  }).lean<SystemRecord>()
}

/** The system's history entries recorded between from and to, newest first. */
async function systemHistoryBetween(
  systemId: Types.ObjectId,
  from: Date,
  to: Date,
): Promise<WithId<SystemHistoryEntry>[]> {
  return SystemHistoryModel.find({ system_id: systemId, updated_at: { $lte: to, $gte: from } })
    .sort({ updated_at: -1 })
    .lean<WithId<SystemHistoryEntry>[]>()
}

async function insertSystemHistory(entry: SystemHistoryEntry): Promise<void> {
  await new SystemHistoryModel(entry).save()
}

// --- Factions

async function findFactionByName(nameLower: string): Promise<FactionRecord | null> {
  return FactionModel.findOne({ name_lower: nameLower }).lean<FactionRecord>()
}

/**
 * A faction with its presence in this system in full, and only the names of its other
 * presence systems. Large factions are present in thousands of systems, so reading every
 * presence in full made each message cost megabytes.
 */
async function findFactionForSystem(nameLower: string, systemId: Types.ObjectId): Promise<FactionRecord | null> {
  const [faction] = await FactionModel.aggregate<FactionRecord>([
    { $match: { name_lower: nameLower } },
    {
      $set: {
        faction_presence: {
          $map: {
            input: { $ifNull: ['$faction_presence', []] },
            as: 'p',
            in: {
              $cond: [
                { $eq: ['$$p.system_id', systemId] },
                '$$p',
                {
                  system_id: '$$p.system_id',
                  system_name: '$$p.system_name',
                  system_name_lower: '$$p.system_name_lower',
                },
              ],
            },
          },
        },
      },
    },
  ])
  return faction ?? null
}

/** The factions with a presence in this system: ids and names only. */
async function listFactionsPresentIn(
  systemId: Types.ObjectId,
): Promise<Pick<FactionRecord, '_id' | 'name' | 'name_lower'>[]> {
  return FactionModel.find({ faction_presence: { $elemMatch: { system_id: systemId } } })
    .select({ _id: 1, name: 1, name_lower: 1 })
    .lean<Pick<FactionRecord, '_id' | 'name' | 'name_lower'>[]>()
}

/** Create or update the faction with this name, and return it as stored. */
async function saveFaction(nameLower: string, faction: RecordUpdate<FactionRecord>): Promise<FactionRecord> {
  return FactionModel.findOneAndUpdate({ name_lower: nameLower }, faction, {
    upsert: true,
    runValidators: true,
    returnDocument: 'after',
  }).lean<FactionRecord>()
}

/**
 * Replace this system's entry in a faction's presence list (exists), or add it, and set the
 * faction's updated_at when given. Only this one entry is written, never the whole list.
 */
async function setFactionPresence(
  nameLower: string,
  presence: FactionPresence,
  options: { exists: boolean; updatedAt?: Date },
): Promise<void> {
  const set: Record<string, unknown> = options.exists ? { 'faction_presence.$[p]': presence } : {}
  if (options.updatedAt) set.updated_at = options.updatedAt
  const update = options.exists
    ? { $set: set }
    : { $push: { faction_presence: presence }, ...(options.updatedAt ? { $set: set } : {}) }
  await FactionModel.updateOne({ name_lower: nameLower }, update, {
    runValidators: true,
    ...(options.exists ? { arrayFilters: [{ 'p.system_id': presence.system_id }] } : {}),
  })
}

/** The faction has left this system. */
async function removeFactionPresence(nameLower: string, systemNameLower: string, updatedAt: Date): Promise<void> {
  await FactionModel.updateOne(
    { name_lower: nameLower },
    { $pull: { faction_presence: { system_name_lower: systemNameLower } }, $set: { updated_at: updatedAt } },
    { runValidators: true },
  )
}

/** The faction's history entries in this system recorded between from and to, newest first. */
async function factionHistoryBetween(
  factionId: Types.ObjectId,
  systemId: Types.ObjectId,
  from: Date,
  to: Date,
): Promise<WithId<FactionHistoryEntry>[]> {
  return FactionHistoryModel.find({
    faction_id: factionId,
    system_id: systemId,
    updated_at: { $lte: to, $gte: from },
  })
    .sort({ updated_at: -1 })
    .lean<WithId<FactionHistoryEntry>[]>()
}

async function insertFactionHistory(entry: FactionHistoryEntry): Promise<void> {
  await new FactionHistoryModel(entry).save()
}

// --- Stations

async function findStationByMarketId(marketId: string): Promise<StationRecord | null> {
  return StationModel.findOne({ market_id: marketId }).lean<StationRecord>()
}

/** When the station was last updated, or null for an unknown station (Spansh importer). */
async function stationUpdatedAt(marketId: string): Promise<Date | null> {
  const station = await StationModel.findOne({ market_id: marketId }, { updated_at: 1 }).lean<StationRecord>()
  return station?.updated_at ?? null
}

/** The stations in this system with any of these names. */
async function findStationsInSystem(systemId: Types.ObjectId, namesLower: string[]): Promise<StationRecord[]> {
  return StationModel.find({ name_lower: { $in: namesLower }, system_id: { $in: [systemId] } }).lean<StationRecord[]>()
}

/** Create or update the station with this market id, and return it as stored. */
async function saveStation(marketId: string, station: RecordUpdate<StationRecord>): Promise<StationRecord> {
  return StationModel.findOneAndUpdate({ market_id: marketId }, station, {
    upsert: true,
    runValidators: true,
    returnDocument: 'after',
  }).lean<StationRecord>()
}

/** The station's history entries recorded between from and to, newest first. */
async function stationHistoryBetween(
  stationId: Types.ObjectId,
  from: Date,
  to: Date,
): Promise<WithId<StationHistoryEntry>[]> {
  return StationHistoryModel.find({ station_id: stationId, updated_at: { $lte: to, $gte: from } })
    .sort({ updated_at: -1 })
    .lean<WithId<StationHistoryEntry>[]>()
}

async function insertStationHistory(entry: StationHistoryEntry): Promise<void> {
  await new StationHistoryModel(entry).save()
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
  saveStation,
  stationHistoryBetween,
  insertStationHistory,
})

export type ListenerData = typeof listenerData
