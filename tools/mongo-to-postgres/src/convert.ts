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

// MongoDB documents to PostgreSQL rows, one collection at a time. Pure functions: copy.ts
// reads the documents and writes the rows, and the tests convert fixture files with them.
//
// Every field is mapped explicitly. Fields the schema no longer has (__v, eddb_id, the old
// faction history `systems` lists, names stored next to an id only to save a lookup) are
// dropped; any other unknown field is counted in the report, never stored.

/** What a conversion dropped or could not convert, by collection. */
export class ConversionReport {
  /** field name -> how many documents had it, for fields the schema doesn't know */
  readonly unknownFields = new Map<string, Map<string, number>>()
  /** documents skipped because a required value (name, address, market id, time) was missing */
  readonly invalid = new Map<string, number>()

  unknown(collection: string, field: string): void {
    const fields = this.unknownFields.get(collection) ?? new Map<string, number>()
    fields.set(field, (fields.get(field) ?? 0) + 1)
    this.unknownFields.set(collection, fields)
  }

  skipInvalid(collection: string): null {
    this.invalid.set(collection, (this.invalid.get(collection) ?? 0) + 1)
    return null
  }

  toJSON(): { unknownFields: Record<string, Record<string, number>>; invalid: Record<string, number> } {
    return {
      unknownFields: Object.fromEntries(
        [...this.unknownFields].map(([collection, fields]) => [collection, Object.fromEntries(fields)]),
      ),
      invalid: Object.fromEntries(this.invalid),
    }
  }
}

/** A document as the MongoDB driver returns it (or parsed from Extended JSON). */
export type MongoDoc = Record<string, unknown>
export type Row = Record<string, unknown>

// --- Values

/** An ObjectId (driver object, { $oid }, or hex string) as the stored form: lowercase hex. */
export function id(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return /^[0-9a-f]{24}$/i.test(value) ? value.toLowerCase() : null
  if (typeof value === 'object') {
    if ('$oid' in value && typeof value.$oid === 'string') return id(value.$oid)
    if ('toHexString' in value && typeof value.toHexString === 'function') {
      return id((value.toHexString as () => string).call(value))
    }
  }
  return null
}

export function date(value: unknown): Date | null {
  if (value === null || value === undefined) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  if (typeof value === 'object' && '$date' in value) return date(value.$date)
  if (typeof value === 'string' || typeof value === 'number') return date(new Date(value))
  return null
}

/** Text, or a number or boolean as text; anything else (an object) is not text. */
function text(value: unknown): string | null {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') return String(value)
  return null
}

function number(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

/** An integer for a bigint column, as a decimal string (system addresses pass 2^53). */
function int8(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value).toString() : null
  if (typeof value === 'object' && '$numberLong' in value) return int8(value.$numberLong)
  if (typeof value !== 'string') return null
  const s = value.trim()
  return /^-?\d+$/.test(s) ? s.replace(/^(-?)0+(?=\d)/, '$1') : null
}

function bool(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function object(value: unknown): MongoDoc {
  return typeof value === 'object' && value !== null ? (value as MongoDoc) : {}
}

/** Count the fields of doc that are neither mapped nor known to be dropped. */
function checkFields(report: ConversionReport, collection: string, doc: MongoDoc, known: Set<string>): void {
  for (const field of Object.keys(doc)) if (!known.has(field)) report.unknown(collection, field)
}

// Fields every collection may carry that the schema drops on purpose
const DROPPED = ['__v', 'eddb_id']

// --- Shapes inside jsonb columns

function nameAliases(value: unknown): { name: string | null; name_lower: string | null }[] {
  return list(value).map((alias) => ({ name: text(object(alias).name), name_lower: text(object(alias).name_lower) }))
}

function systemFactions(value: unknown): Row[] {
  return list(value).map((entry) => {
    const faction = object(entry)
    return { faction_id: id(faction.faction_id), name: text(faction.name), name_lower: text(faction.name_lower) }
  })
}

function systemConflictSide(value: unknown): Row {
  const side = object(value)
  return {
    faction_id: id(side.faction_id),
    name: text(side.name),
    name_lower: text(side.name_lower),
    station_id: id(side.station_id),
    stake: text(side.stake),
    stake_lower: text(side.stake_lower),
    days_won: number(side.days_won),
  }
}

function systemConflicts(value: unknown): Row[] {
  return list(value).map((entry) => {
    const conflict = object(entry)
    return {
      type: text(conflict.type),
      status: text(conflict.status),
      faction1: systemConflictSide(conflict.faction1),
      faction2: systemConflictSide(conflict.faction2),
    }
  })
}

function activeStates(value: unknown): Row[] {
  return list(value).map((entry) => ({ state: text(object(entry).state) }))
}

function trendingStates(value: unknown): Row[] {
  return list(value).map((entry) => ({ state: text(object(entry).state), trend: number(object(entry).trend) }))
}

function factionConflicts(value: unknown): Row[] {
  return list(value).map((entry) => {
    const conflict = object(entry)
    return {
      type: text(conflict.type),
      status: text(conflict.status),
      opponent_name: text(conflict.opponent_name),
      opponent_name_lower: text(conflict.opponent_name_lower),
      opponent_faction_id: id(conflict.opponent_faction_id),
      station_id: id(conflict.station_id),
      stake: text(conflict.stake),
      stake_lower: text(conflict.stake_lower),
      days_won: number(conflict.days_won),
    }
  })
}

/** A faction's state in one system: shared by presences and history. */
function factionState(doc: MongoDoc): Row {
  return {
    state: text(doc.state),
    influence: number(doc.influence),
    happiness: text(doc.happiness),
    active_states: activeStates(doc.active_states),
    pending_states: trendingStates(doc.pending_states),
    recovering_states: trendingStates(doc.recovering_states),
    conflicts: factionConflicts(doc.conflicts),
  }
}
const FACTION_STATE = [
  'state',
  'influence',
  'happiness',
  'active_states',
  'pending_states',
  'recovering_states',
  'conflicts',
]

/** Station services, [{ name, name_lower }], as the list of names the schema stores. */
function serviceNames(value: unknown): string[] {
  return list(value).flatMap((entry) => {
    const name = text(object(entry).name) ?? text(entry)
    return name === null ? [] : [name]
  })
}

function economies(value: unknown): Row[] {
  return list(value).map((entry) => ({ name: text(object(entry).name), proportion: number(object(entry).proportion) }))
}

const CONTROLLING = ['controlling_minor_faction_cased', 'controlling_minor_faction', 'controlling_minor_faction_id']
function controlling(doc: MongoDoc): Row {
  return {
    controlling_minor_faction_cased: text(doc.controlling_minor_faction_cased),
    controlling_minor_faction: text(doc.controlling_minor_faction),
    controlling_minor_faction_id: id(doc.controlling_minor_faction_id),
  }
}

// --- Collections

const SYSTEM_FIELDS = new Set([
  '_id', 'name', 'name_lower', 'name_aliases', 'x', 'y', 'z', 'system_address', 'population', 'government',
  'allegiance', 'state', 'security', 'primary_economy', 'secondary_economy', 'needs_permit', 'reserve_type',
  ...CONTROLLING, 'factions', 'conflicts', 'updated_at', ...DROPPED,
]) // prettier-ignore

/** ebgssystemv5 -> systems */
export function systemRow(doc: MongoDoc, report: ConversionReport): Row | null {
  checkFields(report, 'ebgssystemv5', doc, SYSTEM_FIELDS)
  const _id = id(doc._id)
  const name = text(doc.name)
  const address = int8(doc.system_address)
  if (!_id || name === null || address === null) return report.skipInvalid('ebgssystemv5')
  return {
    _id,
    name,
    name_lower: text(doc.name_lower) ?? name.toLowerCase(),
    name_aliases: nameAliases(doc.name_aliases),
    x: number(doc.x),
    y: number(doc.y),
    z: number(doc.z),
    system_address: address,
    population: int8(doc.population),
    government: text(doc.government),
    allegiance: text(doc.allegiance),
    state: text(doc.state),
    security: text(doc.security),
    primary_economy: text(doc.primary_economy),
    secondary_economy: text(doc.secondary_economy),
    needs_permit: bool(doc.needs_permit),
    reserve_type: text(doc.reserve_type),
    ...controlling(doc),
    factions: systemFactions(doc.factions),
    conflicts: systemConflicts(doc.conflicts),
    updated_at: date(doc.updated_at),
  }
}

const SYSTEM_HISTORY_FIELDS = new Set([
  '_id', 'system_id', 'system_name', 'system_name_lower', 'updated_at', 'updated_by', 'population', 'government',
  'allegiance', 'state', 'security', ...CONTROLLING, 'factions', 'conflicts', ...DROPPED,
]) // prettier-ignore

/** ebgshistorysystemv5 -> system_history (system_name is the system's; it isn't stored twice) */
export function systemHistoryRow(doc: MongoDoc, report: ConversionReport): Row | null {
  checkFields(report, 'ebgshistorysystemv5', doc, SYSTEM_HISTORY_FIELDS)
  const _id = id(doc._id)
  const systemId = id(doc.system_id)
  const updatedAt = date(doc.updated_at)
  if (!_id || !systemId || !updatedAt) return report.skipInvalid('ebgshistorysystemv5')
  return {
    _id,
    system_id: systemId,
    updated_at: updatedAt,
    updated_by: text(doc.updated_by),
    population: int8(doc.population),
    government: text(doc.government),
    allegiance: text(doc.allegiance),
    state: text(doc.state),
    security: text(doc.security),
    ...controlling(doc),
    factions: systemFactions(doc.factions),
    conflicts: systemConflicts(doc.conflicts),
  }
}

const FACTION_FIELDS = new Set([
  '_id', 'name', 'name_lower', 'updated_at', 'government', 'allegiance', 'home_system_name', 'is_player_faction',
  'faction_presence', ...DROPPED,
]) // prettier-ignore
const PRESENCE_FIELDS = new Set([
  'system_name', 'system_name_lower', 'system_id', ...FACTION_STATE, 'updated_at', '_id',
]) // prettier-ignore

/** ebgsfactionv5 -> factions, and its faction_presence list -> faction_presence rows (in list order). */
export function factionRows(
  doc: MongoDoc,
  report: ConversionReport,
): { faction: Row; presences: Row[]; duplicatePresences: number } | null {
  checkFields(report, 'ebgsfactionv5', doc, FACTION_FIELDS)
  const _id = id(doc._id)
  const name = text(doc.name)
  if (!_id || name === null) return report.skipInvalid('ebgsfactionv5')
  const presences: Row[] = []
  const seen = new Set<string>()
  let duplicatePresences = 0
  for (const entry of list(doc.faction_presence)) {
    const presence = object(entry)
    checkFields(report, 'ebgsfactionv5.faction_presence', presence, PRESENCE_FIELDS)
    const systemId = id(presence.system_id)
    if (!systemId) {
      report.skipInvalid('ebgsfactionv5.faction_presence')
      continue
    }
    // One presence per system (the key): an old list with the same system twice keeps the first
    if (seen.has(systemId)) {
      duplicatePresences += 1
      continue
    }
    seen.add(systemId)
    presences.push({
      faction_id: _id,
      system_id: systemId,
      system_name: text(presence.system_name),
      system_name_lower: text(presence.system_name_lower),
      ...factionState(presence),
      updated_at: date(presence.updated_at),
    })
  }
  return {
    faction: {
      _id,
      name,
      name_lower: text(doc.name_lower) ?? name.toLowerCase(),
      government: text(doc.government),
      allegiance: text(doc.allegiance),
      home_system_name: text(doc.home_system_name),
      is_player_faction: bool(doc.is_player_faction),
      updated_at: date(doc.updated_at),
    },
    presences,
    duplicatePresences,
  }
}

const FACTION_HISTORY_FIELDS = new Set([
  '_id', 'faction_id', 'faction_name', 'faction_name_lower', 'updated_at', 'updated_by', 'system', 'system_lower',
  'system_id', ...FACTION_STATE, 'left', 'systems', ...DROPPED,
]) // prettier-ignore

/** ebgshistoryfactionv5 -> faction_history (the faction's name comes from its record) */
export function factionHistoryRow(doc: MongoDoc, report: ConversionReport): Row | null {
  checkFields(report, 'ebgshistoryfactionv5', doc, FACTION_HISTORY_FIELDS)
  const _id = id(doc._id)
  const factionId = id(doc.faction_id)
  const systemId = id(doc.system_id)
  const updatedAt = date(doc.updated_at)
  if (!_id || !factionId || !systemId || !updatedAt) return report.skipInvalid('ebgshistoryfactionv5')
  return {
    _id,
    faction_id: factionId,
    system_id: systemId,
    system: text(doc.system),
    system_lower: text(doc.system_lower),
    updated_at: updatedAt,
    updated_by: text(doc.updated_by),
    ...factionState(doc),
    left: bool(doc.left),
  }
}

const STATION_FIELDS = new Set([
  '_id', 'name', 'name_lower', 'name_aliases', 'market_id', 'type', 'system', 'system_lower', 'system_id',
  'government', 'economy', 'all_economies', 'allegiance', 'state', 'distance_from_star', ...CONTROLLING,
  'services', 'updated_at', ...DROPPED,
]) // prettier-ignore

/** ebgsstationv5 -> stations */
export function stationRow(doc: MongoDoc, report: ConversionReport): Row | null {
  checkFields(report, 'ebgsstationv5', doc, STATION_FIELDS)
  const _id = id(doc._id)
  const name = text(doc.name)
  const marketId = int8(doc.market_id)
  if (!_id || name === null || marketId === null) return report.skipInvalid('ebgsstationv5')
  return {
    _id,
    name,
    name_lower: text(doc.name_lower) ?? name.toLowerCase(),
    name_aliases: nameAliases(doc.name_aliases),
    market_id: marketId,
    type: text(doc.type),
    system: text(doc.system),
    system_lower: text(doc.system_lower),
    system_id: id(doc.system_id),
    government: text(doc.government),
    economy: text(doc.economy),
    all_economies: economies(doc.all_economies),
    allegiance: text(doc.allegiance),
    state: text(doc.state),
    distance_from_star: number(doc.distance_from_star),
    ...controlling(doc),
    services: serviceNames(doc.services),
    updated_at: date(doc.updated_at),
  }
}

const STATION_HISTORY_FIELDS = new Set([
  '_id', 'station_id', 'station_name', 'station_name_lower', 'updated_at', 'updated_by', 'type', 'government',
  'allegiance', 'state', ...CONTROLLING, 'services', ...DROPPED,
]) // prettier-ignore

/** ebgshistorystationv5 -> station_history */
export function stationHistoryRow(doc: MongoDoc, report: ConversionReport): Row | null {
  checkFields(report, 'ebgshistorystationv5', doc, STATION_HISTORY_FIELDS)
  const _id = id(doc._id)
  const stationId = id(doc.station_id)
  const updatedAt = date(doc.updated_at)
  if (!_id || !stationId || !updatedAt) return report.skipInvalid('ebgshistorystationv5')
  return {
    _id,
    station_id: stationId,
    updated_at: updatedAt,
    updated_by: text(doc.updated_by),
    type: text(doc.type),
    government: text(doc.government),
    allegiance: text(doc.allegiance),
    state: text(doc.state),
    ...controlling(doc),
    services: serviceNames(doc.services),
  }
}

/** ticktimesv4 -> ticks */
export function tickRow(doc: MongoDoc, report: ConversionReport): Row | null {
  checkFields(report, 'ticktimesv4', doc, new Set(['_id', 'time', 'updated_at', ...DROPPED]))
  const _id = id(doc._id)
  const time = date(doc.time)
  if (!_id || !time) return report.skipInvalid('ticktimesv4')
  return { _id, time, updated_at: date(doc.updated_at) }
}

const CONFIG_FIELDS = new Set([
  '_id', 'guild_id', 'admin_channel_id', 'user_role_id', 'blacklisted_software', 'version_software',
  'whitelisted_software', 'time_offset', ...DROPPED,
]) // prettier-ignore

/** configs -> configs (the one settings row) */
export function configRow(doc: MongoDoc, report: ConversionReport): Row | null {
  checkFields(report, 'configs', doc, CONFIG_FIELDS)
  const _id = id(doc._id)
  if (!_id) return report.skipInvalid('configs')
  const strings = (value: unknown): string[] => list(value).flatMap((v) => (typeof v === 'string' ? [v] : []))
  return {
    _id,
    guild_id: text(doc.guild_id),
    admin_channel_id: text(doc.admin_channel_id),
    user_role_id: text(doc.user_role_id),
    blacklisted_software: strings(doc.blacklisted_software),
    version_software: list(doc.version_software).map((entry) => ({
      name: text(object(entry).name) ?? '',
      version: text(object(entry).version) ?? '',
    })),
    whitelisted_software: strings(doc.whitelisted_software),
    time_offset: int8(doc.time_offset) ?? '0',
  }
}

const USER_FIELDS = new Set([
  '_id', 'id', 'username', 'avatar', 'discriminator', 'access', 'factions', 'systems', 'stations', ...DROPPED,
]) // prettier-ignore
const ACCESS = new Set(['NORMAL', 'BANNED', 'ADMIN'])

/** ebgsusers -> users (an unknown access level becomes NORMAL) */
export function userRow(doc: MongoDoc, report: ConversionReport): Row | null {
  checkFields(report, 'ebgsusers', doc, USER_FIELDS)
  const _id = id(doc._id)
  const discordId = text(doc.id)
  if (!_id || discordId === null) return report.skipInvalid('ebgsusers')
  const access = text(doc.access)?.toUpperCase() ?? 'NORMAL'
  const monitored = (value: unknown): Row[] =>
    list(value).flatMap((entry) => {
      const item = object(entry)
      const itemId = id(item.id)
      return itemId ? [{ id: itemId, name: text(item.name), name_lower: text(item.name_lower) }] : []
    })
  return {
    _id,
    id: discordId,
    username: text(doc.username),
    avatar: text(doc.avatar),
    discriminator: text(doc.discriminator),
    access: ACCESS.has(access) ? access : 'NORMAL',
    factions: monitored(doc.factions),
    systems: monitored(doc.systems),
    stations: monitored(doc.stations),
  }
}
