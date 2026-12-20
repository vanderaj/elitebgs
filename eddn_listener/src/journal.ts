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

// Stores EDDN journal messages: systems and their factions (FSDJump, Location, CarrierJump)
// and stations (Docked). Each message updates the current-state record and, when something
// changed, appends a history entry, in one transaction.

import lodash from 'lodash'
import type { Types } from 'mongoose'
import semver from 'semver'

import { reportError } from './bugsnag.ts'
import { listenerData, type ListenerData } from './data/listener.ts'
import type {
  FactionConflict,
  FactionHistoryEntry,
  FactionPresence,
  FactionRecord,
  ListenerConfig,
  StateEntry,
  StationHistoryEntry,
  StationRecord,
  StationService,
  SystemConflict,
  SystemFactionRef,
  SystemHistoryEntry,
  SystemRecord,
  TrendingStateEntry,
} from './data/models.ts'
import {
  dockMessageSchema,
  headerSchema,
  jumpMessageSchema,
  type DockMessage,
  type JumpMessage,
  type MessageFaction,
  type MessageHeader,
} from './eddn/messages.ts'
import { nonBGSFactions } from './non-bgs-factions.ts'

/** The EDDN schemas whose messages the journal handles. */
export const JOURNAL_SCHEMAS: readonly string[] = ['https://eddn.edcd.io/schemas/journal/1']

const JUMP_EVENTS = new Set(['FSDJump', 'Location', 'CarrierJump'])
// History entries this recent are checked for a match before writing a new one: clients
// send cached data, which would otherwise add old states back into the history
const HISTORY_WINDOW_MS = 48 * 60 * 60 * 1000
const OLDEST_TIMESTAMP = new Date('2017-10-07T00:00:00Z')

/**
 * An EDDN message the listener deliberately ignores (old or unknown software, fleet
 * carriers, non-BGS factions...). Expected and frequent, so counted rather than reported.
 */
export class MessageRejected extends Error {
  readonly reason: string

  constructor(reason: string, message: string) {
    super(message)
    this.name = 'MessageRejected'
    this.reason = reason
  }
}

/** Rejections since startup, by reason (shown by the listener's /health endpoint). */
export const rejections: Record<string, number> = {}
/** Messages that failed with an unexpected error (not a rejection); the importer reports it. */
export const failures = { count: 0 }

function countRejection(reason: string): void {
  rejections[reason] = (rejections[reason] ?? 0) + 1
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** Coordinates as the game stores them: multiples of 1/32 ly. */
export function correctCoordinates(value: number): number {
  return Math.round(value * 32) / 32
}

function orDefault(value: string | undefined, fallback: string): string {
  return value === undefined || value === '' ? fallback : value
}

/** Whether two lists hold the same entries, in any order. */
function sameEntries(a: readonly object[] | undefined, b: readonly object[], key: string): boolean {
  return lodash.isEqual(lodash.sortBy(a, [key]), lodash.sortBy(b, [key]))
}

function factionIdFor(factions: readonly FactionRecord[], name: string): Types.ObjectId {
  const nameLower = name.toLowerCase()
  const faction = factions.find((dbFaction) => dbFaction.name_lower === nameLower)
  if (!faction) throw new Error(`Faction ${name} is not among the system's factions`)
  return faction._id
}

/** Whether the system data matches none of these history entries. */
function differsFromSystemHistory(
  message: JumpMessage,
  history: readonly SystemHistoryEntry[],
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

/** The faction's states in one system, as a message gives them. */
interface FactionUpdate {
  activeStates: StateEntry[]
  pendingStates: TrendingStateEntry[]
  recoveringStates: TrendingStateEntry[]
  conflicts: FactionConflict[]
  happiness: string
  /** Write a history entry and the presence */
  doUpdate: boolean
  /** Set the presence's time even when nothing else changed */
  doUpdateTime: boolean
  /** The newest recent history entry, when the history was read */
  lastHistoryRecord: FactionHistoryEntry | null
}

function sameFactionStates(
  stored: Pick<
    FactionPresence,
    'state' | 'influence' | 'happiness' | 'conflicts' | 'active_states' | 'pending_states' | 'recovering_states'
  >,
  messageFaction: MessageFaction,
  update: Pick<FactionUpdate, 'activeStates' | 'pendingStates' | 'recoveringStates' | 'conflicts' | 'happiness'>,
): boolean {
  return (
    stored.state === messageFaction.FactionState.toLowerCase() &&
    stored.influence === messageFaction.Influence &&
    // The stored form ("none" when the message has none), so unchanged data matches
    stored.happiness === update.happiness &&
    Array.isArray(stored.conflicts) &&
    sameEntries(stored.conflicts, update.conflicts, 'opponent_name_lower') &&
    sameEntries(stored.active_states, update.activeStates, 'state') &&
    sameEntries(stored.pending_states, update.pendingStates, 'state') &&
    sameEntries(stored.recovering_states, update.recoveringStates, 'state')
  )
}

/** Whether the station data matches none of these history entries. */
function differsFromStationHistory(
  message: DockMessage,
  history: readonly StationHistoryEntry[],
  serviceArray: readonly StationService[],
): boolean {
  return !history.some(
    (item) =>
      item.government === message.StationGovernment.toLowerCase() &&
      item.allegiance === message.StationAllegiance.toLowerCase() &&
      item.state === message.StationFaction.FactionState.toLowerCase() &&
      item.controlling_minor_faction === message.StationFaction.Name.toLowerCase() &&
      item.type === message.StationType.toLowerCase() &&
      sameEntries(item.services, serviceArray, 'name_lower'),
  )
}

export interface JournalOptions {
  /** The current time in ms. Tests replace it to replay old messages as if they were live. */
  now?: () => number
  /** Recorded as updated_by in history. The Spansh importer sets 'Spansh'. */
  source?: string
  /** A trusted source (the Spansh importer) skips the software checks, not the timestamp check. */
  trustedSource?: boolean
  /** Database access; tests pass one with a failing write */
  data?: ListenerData
}

export class Journal {
  readonly now: () => number
  readonly source: string
  readonly trustedSource: boolean
  readonly #data: ListenerData

  constructor(options: JournalOptions = {}) {
    this.now = options.now ?? (() => Date.now())
    this.source = options.source ?? 'EDDN'
    this.trustedSource = options.trustedSource ?? false
    this.#data = options.data ?? listenerData
  }

  /** Store one journal message (the envelope's message and header). Never throws. */
  async trackSystem(message: unknown, header: unknown): Promise<void> {
    // Game versions below 4 (or none) come from the separate Legacy galaxy or from
    // clients too old to say: their BGS data doesn't belong with the live galaxy's.
    const gameversion = isRecord(header) && typeof header.gameversion === 'string' ? header.gameversion : ''
    if (!gameversion || !(Number.parseFloat(gameversion) >= 4)) {
      countRejection('legacy-game-version')
      return
    }
    if (!isRecord(message)) {
      countRejection('invalid-message')
      return
    }
    if (typeof message.event === 'string' && JUMP_EVENTS.has(message.event)) {
      await this.#handle(message, () => this.#trackJump(message, header))
    }
    if (message.event === 'Docked' || (message.event === 'Location' && message.Docked)) {
      await this.#handle(message, () => this.#trackDock(message, header))
    }
  }

  async #handle(message: unknown, track: () => Promise<void>): Promise<void> {
    try {
      await track()
    } catch (err) {
      if (err instanceof MessageRejected) {
        countRejection(err.reason)
      } else {
        failures.count++
        reportError(err, { metaData: { message } })
      }
    }
  }

  /** Check an FSDJump, Location or CarrierJump message, and fill in its defaults. */
  async checkMessageJump(raw: unknown, rawHeader: unknown): Promise<JumpMessage> {
    const parsed = jumpMessageSchema.safeParse(raw)
    const header = headerSchema.safeParse(rawHeader)
    if (!parsed.success || !header.success) throw new MessageRejected('invalid-message', 'Message is not valid')
    const message: JumpMessage = {
      ...parsed.data,
      SystemFaction: {
        Name: parsed.data.SystemFaction.Name,
        FactionState: orDefault(parsed.data.SystemFaction.FactionState, 'None'),
      },
      Population: parsed.data.Population ?? 0,
      Conflicts: parsed.data.Conflicts ?? [],
    }
    await this.#checkSoftwareAndTimestamp(message.timestamp, header.data)
    return message
  }

  /** Check a Docked (or docked Location) message, and fill in its defaults. */
  async checkMessageDock(raw: unknown, rawHeader: unknown): Promise<DockMessage> {
    const parsed = dockMessageSchema.safeParse(raw)
    const header = headerSchema.safeParse(rawHeader)
    if (!parsed.success || !header.success) throw new MessageRejected('invalid-message', 'Message is not valid')
    const input = parsed.data
    if (input.StationType === 'FleetCarrier') throw new MessageRejected('fleet-carrier', 'Message from Fleet Carrier')
    if (input.StationType === 'MegaShip') throw new MessageRejected('megaship', 'Message from Mega Ship')
    const ownerLower = input.StationFaction.Name.toLowerCase()
    if (nonBGSFactions.some((name) => name.toLowerCase() === ownerLower)) {
      throw new MessageRejected('non-bgs-faction-station', 'Station owned by Non BGS Faction')
    }
    const message: DockMessage = {
      ...input,
      StationFaction: {
        Name: input.StationFaction.Name,
        FactionState: orDefault(input.StationFaction.FactionState, 'None'),
      },
      StationAllegiance: orDefault(input.StationAllegiance, 'Independent'),
    }
    await this.#checkSoftwareAndTimestamp(message.timestamp, header.data)
    return message
  }

  /**
   * Reject blacklisted software, versions below the configured minimum, software not on the
   * whitelist, and timestamps before 2017-10-07 or further in the future than time_offset allows.
   */
  async #checkSoftwareAndTimestamp(timestamp: string, header: MessageHeader): Promise<void> {
    const config = await this.#data.getListenerConfig()
    if (this.trustedSource) {
      this.#checkTimestamp(timestamp, config)
      return
    }
    const matches = (patterns: readonly string[]): boolean =>
      patterns.some((pattern) => new RegExp(pattern, 'i').test(header.softwareName))
    if (matches(config.blacklisted_software)) {
      throw new MessageRejected('blacklisted-software', `Message from blacklisted software ${header.softwareName}`)
    }
    // Minimum versions name the software exactly (case-insensitive); names such as
    // "E:D Market Connector [Windows]" are not regular expressions.
    const minimum = config.version_software.find(
      (software) => software.name.toLowerCase() === header.softwareName.toLowerCase(),
    )
    if (minimum) {
      const version = semver.coerce(header.softwareVersion)
      if (version === null) {
        throw new MessageRejected(
          'unparseable-software-version',
          `Message from unparseable version ${header.softwareVersion} software ${header.softwareName}`,
        )
      }
      const required = semver.coerce(minimum.version)
      if (required === null) throw new Error(`The minimum version for ${minimum.name} is not a version`)
      if (semver.lt(version, required)) {
        throw new MessageRejected(
          'old-software-version',
          `Message from old version ${header.softwareVersion} software ${header.softwareName}`,
        )
      }
    }
    if (!matches(config.whitelisted_software)) {
      throw new MessageRejected(
        'not-whitelisted-software',
        `Message not from whitelisted software ${header.softwareName}`,
      )
    }
    this.#checkTimestamp(timestamp, config)
  }

  #checkTimestamp(timestamp: string, config: ListenerConfig): void {
    const messageTime = new Date(timestamp)
    const latest = new Date(this.now() + config.time_offset)
    if (messageTime < OLDEST_TIMESTAMP || messageTime > latest) {
      throw new MessageRejected('timestamp-out-of-range', 'Message timestamp too old or in the future')
    }
  }

  // --- Systems and factions

  async #trackJump(raw: Record<string, unknown>, header: unknown): Promise<void> {
    const checked = await this.checkMessageJump(raw, header)
    // Leave out factions that don't take part in the BGS
    const message: JumpMessage = {
      ...checked,
      Factions: checked.Factions.filter((faction) => !nonBGSFactions.includes(faction.Name)),
    }
    // No BGS without minor factions, nor in systems run from a prison megaship (government
    // Prison, controlled by e.g. the Independent Detention Foundation). A non-BGS faction in
    // control is not enough on its own: the Pilots' Federation runs Shinrarta Dezhra.
    if (message.Factions.length === 0 || message.SystemGovernment.toLowerCase() === '$government_prison;') {
      throw new MessageRejected('no-bgs-factions', 'System has no BGS factions')
    }
    const data = this.#data
    const systemAddress = String(message.SystemAddress)
    await data.inTransaction(async () => {
      const system =
        (await data.findSystemByAddress(systemAddress)) ??
        // A system seen for the first time starts as a basic record
        (await data.saveSystem(systemAddress, {
          name: message.StarSystem,
          name_lower: message.StarSystem.toLowerCase(),
          system_address: systemAddress,
          x: correctCoordinates(message.StarPos[0]),
          y: correctCoordinates(message.StarPos[1]),
          z: correctCoordinates(message.StarPos[2]),
          primary_economy: message.SystemEconomy,
          secondary_economy: message.SystemSecondEconomy,
        }))

      // One at a time: MongoDB doesn't support parallel operations in a transaction, and a
      // retry started while a sibling is still running fails with ConflictingOperationInProgress
      const factions: FactionRecord[] = []
      for (const messageFaction of message.Factions) {
        const nameLower = messageFaction.Name.toLowerCase()
        const faction =
          (await data.findFactionForSystem(nameLower, system._id)) ??
          (await data.saveFaction(nameLower, {
            name: messageFaction.Name,
            name_lower: nameLower,
            government: messageFaction.Government,
            allegiance: messageFaction.Allegiance,
          }))
        factions.push(faction)
      }

      const factionArray: SystemFactionRef[] = message.Factions.map((faction) => ({
        name: faction.Name,
        name_lower: faction.Name.toLowerCase(),
        faction_id: factionIdFor(factions, faction.Name),
      }))

      // The stations at stake in the system's conflicts, where the database knows them
      const stationsAtStake = message.Conflicts.flatMap((conflict) => [
        conflict.Faction1.Stake.toLowerCase(),
        conflict.Faction2.Stake.toLowerCase(),
      ])
      const stations = await data.findStationsInSystem(system._id, stationsAtStake)
      const stationIdFor = (stake: string): Types.ObjectId | null =>
        stations.find(
          (dbStation) =>
            dbStation.system_id?.equals(system._id) === true && dbStation.name_lower === stake.toLowerCase(),
        )?._id ?? null

      const conflictsArray: SystemConflict[] = message.Conflicts.map((conflict) => ({
        type: conflict.WarType,
        status: conflict.Status,
        faction1: {
          faction_id: factionIdFor(factions, conflict.Faction1.Name),
          name: conflict.Faction1.Name,
          name_lower: conflict.Faction1.Name.toLowerCase(),
          station_id: stationIdFor(conflict.Faction1.Stake),
          stake: conflict.Faction1.Stake,
          stake_lower: conflict.Faction1.Stake.toLowerCase(),
          days_won: conflict.Faction1.WonDays,
        },
        faction2: {
          faction_id: factionIdFor(factions, conflict.Faction2.Name),
          name: conflict.Faction2.Name,
          name_lower: conflict.Faction2.Name.toLowerCase(),
          station_id: stationIdFor(conflict.Faction2.Stake),
          stake: conflict.Faction2.Stake,
          stake_lower: conflict.Faction2.Stake.toLowerCase(),
          days_won: conflict.Faction2.WonDays,
        },
      }))

      const updatedSystem = await this.#saveSystem(message, system, factionArray, conflictsArray)
      // Undefined when the system already has newer data. Then the message's factions are
      // stale too: updating them from it would remove factions that have arrived since, or
      // add back ones that have left.
      if (updatedSystem) await this.#saveFactions(message, factions, stations, updatedSystem)
    })
  }

  /** Update the system record (and its history when something changed), unless it has newer data. */
  async #saveSystem(
    message: JumpMessage,
    system: SystemRecord,
    factionArray: SystemFactionRef[],
    conflictsArray: SystemConflict[],
  ): Promise<SystemRecord | undefined> {
    const data = this.#data
    const systemAddress = String(message.SystemAddress)
    const messageTime = new Date(message.timestamp)
    const controllingNameLower = message.SystemFaction.Name.toLowerCase()
    const controllingFactionId =
      factionArray.find((faction) => faction.name_lower === controllingNameLower)?.faction_id ?? null

    // Sets the system_address and secondary economy for systems that don't have them yet
    if (!system.system_address || !system.secondary_economy) {
      system.system_address = systemAddress
      system.secondary_economy = message.SystemSecondEconomy
    }

    // Disregard old messages but accept basic records created without an updated time
    if (system.updated_at && system.updated_at >= messageTime) return undefined

    // A renamed system: same address and position, new name. Keep the old name as an alias.
    system.name_aliases ??= []
    let nameIsDifferent = false
    if (
      system.system_address === systemAddress &&
      system.x === correctCoordinates(message.StarPos[0]) &&
      system.y === correctCoordinates(message.StarPos[1]) &&
      system.z === correctCoordinates(message.StarPos[2]) &&
      system.name !== message.StarSystem
    ) {
      // Unique aliases: cached data from before the rename, or a rename back, adds nothing
      const { name, name_lower: nameLower } = system
      if (!system.name_aliases.some((alias) => alias.name === name && alias.name_lower === nameLower)) {
        system.name_aliases.push({ name, name_lower: nameLower })
      }
      system.name = message.StarSystem
      system.name_lower = message.StarSystem.toLowerCase()
      nameIsDifferent = true
    }

    let history: SystemHistoryEntry | null = null
    if (
      system.government !== message.SystemGovernment.toLowerCase() ||
      system.allegiance !== message.SystemAllegiance.toLowerCase() ||
      system.state !== message.SystemFaction.FactionState.toLowerCase() ||
      system.security !== message.SystemSecurity.toLowerCase() ||
      system.population !== message.Population ||
      system.controlling_minor_faction !== controllingNameLower ||
      !system.conflicts ||
      nameIsDifferent ||
      !sameEntries(system.conflicts, conflictsArray, 'faction1.name_lower') ||
      !sameEntries(system.factions, factionArray, 'name_lower')
    ) {
      const timeNow = this.now()
      const recent = await data.systemHistoryBetween(
        system._id,
        new Date(timeNow - HISTORY_WINDOW_MS),
        new Date(timeNow),
      )
      if (differsFromSystemHistory(message, recent, factionArray, conflictsArray)) {
        system.government = message.SystemGovernment
        system.allegiance = message.SystemAllegiance
        system.state = message.SystemFaction.FactionState
        system.security = message.SystemSecurity
        system.population = message.Population
        system.controlling_minor_faction_cased = message.SystemFaction.Name
        system.controlling_minor_faction = message.SystemFaction.Name
        system.controlling_minor_faction_id = controllingFactionId
        system.factions = factionArray
        system.conflicts = conflictsArray
        system.updated_at = messageTime
        history = {
          updated_at: messageTime,
          updated_by: this.source,
          government: message.SystemGovernment,
          allegiance: message.SystemAllegiance,
          state: message.SystemFaction.FactionState,
          security: message.SystemSecurity,
          population: message.Population,
          controlling_minor_faction_cased: message.SystemFaction.Name,
          controlling_minor_faction: message.SystemFaction.Name,
          controlling_minor_faction_id: controllingFactionId,
          factions: factionArray,
          conflicts: conflictsArray,
          system_id: system._id,
          system_name: system.name,
          system_name_lower: system.name_lower,
        }
      }
    } else {
      // Nothing changed: just record that the data is current
      system.updated_at = messageTime
    }

    const saved = await data.saveSystem(systemAddress, system)
    if (history) await data.insertSystemHistory(history)
    return saved
  }

  /** Update the factions' presences in the system (and their history), and record those that left. */
  async #saveFactions(
    message: JumpMessage,
    factions: FactionRecord[],
    stations: StationRecord[],
    system: SystemRecord,
  ): Promise<void> {
    const data = this.#data
    const messageTime = new Date(message.timestamp)
    const systemNameLower = message.StarSystem.toLowerCase()

    // Factions the database has in this system that the message no longer lists have left
    const presentInDb = await data.listFactionsPresentIn(system._id)
    const left = presentInDb.filter((inDb) => !factions.some((faction) => faction.name_lower === inDb.name_lower))
    for (const faction of left) {
      await data.removeFactionPresence(faction.name_lower, systemNameLower, messageTime)
      // and record that it left, so its history in this system ends here
      await data.insertFactionHistory({
        updated_at: messageTime,
        updated_by: this.source,
        system: message.StarSystem,
        system_lower: systemNameLower,
        system_id: system._id,
        faction_id: faction._id,
        faction_name: faction.name,
        faction_name_lower: faction.name_lower,
        state: 'none',
        influence: 0,
        happiness: '',
        active_states: [],
        pending_states: [],
        recovering_states: [],
        conflicts: [],
        left: true,
      })
    }

    for (const faction of factions) {
      const presences = (faction.faction_presence ??= [])
      const presence = presences.find((p) => p.system_id.equals(system._id))
      const presenceUpdatedAt = presence?.updated_at ?? null
      // Ignore old data. No presence (or no time) in this system yet means the message is new
      // information for it: the faction's own updated_at comes from other systems, and the
      // system record's time has already ruled out stale messages.
      if (presenceUpdatedAt && presenceUpdatedAt >= messageTime) continue

      const messageFaction = message.Factions.find((f) => f.Name.toLowerCase() === faction.name_lower)
      if (!messageFaction) throw new Error(`Faction ${faction.name} is not in the message`)
      const update = await this.#factionUpdate(messageFaction, faction, message, factions, stations, system)

      if (update.doUpdate || update.doUpdateTime) {
        // Write only this system's presence: large factions are present in over a thousand
        // systems, and rewriting the whole list made every update cost that much
        await data.setFactionPresence(
          faction.name_lower,
          {
            system_name: message.StarSystem,
            system_name_lower: systemNameLower,
            system_id: system._id,
            state: messageFaction.FactionState,
            influence: messageFaction.Influence,
            happiness: update.happiness,
            active_states: update.activeStates,
            pending_states: update.pendingStates,
            recovering_states: update.recoveringStates,
            conflicts: update.conflicts,
            updated_at: messageTime,
          },
          { exists: presence !== undefined, updatedAt: messageTime },
        )
      } else {
        // The message matched recent history: bring the presence up to the newest entry
        const last = update.lastHistoryRecord
        if (last && (presenceUpdatedAt === null || last.updated_at > presenceUpdatedAt)) {
          if (presences.some((p) => p.system_id.equals(last.system_id))) {
            await data.setFactionPresence(
              faction.name_lower,
              {
                system_name: last.system,
                system_name_lower: last.system_lower,
                system_id: last.system_id,
                state: last.state,
                influence: last.influence,
                happiness: last.happiness,
                active_states: last.active_states,
                pending_states: last.pending_states,
                recovering_states: last.recovering_states,
                conflicts: last.conflicts,
                updated_at: last.updated_at,
              },
              { exists: true },
            )
          }
        }
      }

      if (update.doUpdate) {
        await data.insertFactionHistory({
          updated_at: messageTime,
          updated_by: this.source,
          system: message.StarSystem,
          system_lower: systemNameLower,
          system_id: system._id,
          faction_id: faction._id,
          faction_name: faction.name,
          faction_name_lower: faction.name_lower,
          state: messageFaction.FactionState,
          influence: messageFaction.Influence,
          happiness: update.happiness,
          active_states: update.activeStates,
          pending_states: update.pendingStates,
          recovering_states: update.recoveringStates,
          conflicts: update.conflicts,
        })
      }
    }
  }

  /** The faction's states in this system from the message, and whether to store them. */
  async #factionUpdate(
    messageFaction: MessageFaction,
    dbFaction: FactionRecord,
    message: JumpMessage,
    factions: readonly FactionRecord[],
    stations: readonly StationRecord[],
    system: SystemRecord,
  ): Promise<FactionUpdate> {
    const happiness =
      messageFaction.Happiness === undefined || messageFaction.Happiness === ''
        ? 'none'
        : messageFaction.Happiness.toLowerCase()
    const activeStates = (messageFaction.ActiveStates ?? []).map((s) => ({ state: s.State.toLowerCase() }))
    const pendingStates = (messageFaction.PendingStates ?? []).map((s) => ({
      state: s.State.toLowerCase(),
      trend: s.Trend,
    }))
    const recoveringStates = (messageFaction.RecoveringStates ?? []).map((s) => ({
      state: s.State.toLowerCase(),
      trend: s.Trend,
    }))

    // This faction's side of each conflict it takes part in
    const nameLower = dbFaction.name_lower
    const conflicts: FactionConflict[] = message.Conflicts.filter(
      (conflict) =>
        conflict.Faction1.Name.toLowerCase() === nameLower || conflict.Faction2.Name.toLowerCase() === nameLower,
    ).map((conflict) => {
      const [own, other] =
        conflict.Faction1.Name.toLowerCase() === nameLower
          ? [conflict.Faction1, conflict.Faction2]
          : [conflict.Faction2, conflict.Faction1]
      const opponent = other.Name
      const stake = own.Stake
      // The station at stake might not be in the database: nobody has docked there yet, or
      // it is a base you can't dock at
      const station = stations.find((s) => s.name_lower === stake.toLowerCase())
      return {
        type: conflict.WarType,
        status: conflict.Status,
        opponent_name: opponent,
        opponent_name_lower: opponent.toLowerCase(),
        opponent_faction_id: factionIdFor(factions, opponent),
        station_id: station?._id ?? null,
        stake,
        stake_lower: stake.toLowerCase(),
        days_won: own.WonDays,
      }
    })

    const update: FactionUpdate = {
      activeStates,
      pendingStates,
      recoveringStates,
      conflicts,
      happiness,
      doUpdate: true,
      // A newer faction time means a newer message from another system has updated it
      doUpdateTime: !(dbFaction.updated_at && dbFaction.updated_at > new Date(message.timestamp)),
      lastHistoryRecord: null,
    }

    const systemNameLower = message.StarSystem.toLowerCase()
    const presence = (dbFaction.faction_presence ?? []).find((p) => p.system_name_lower === systemNameLower)
    if (presence && sameFactionStates(presence, messageFaction, update)) {
      // The stored presence already says this
      update.doUpdate = false
    } else {
      const timeNow = this.now()
      const recent = await this.#data.factionHistoryBetween(
        dbFaction._id,
        system._id,
        new Date(timeNow - HISTORY_WINDOW_MS),
        new Date(timeNow),
      )
      update.lastHistoryRecord = recent[0] ?? null
      // The same as a recent entry: cached data, not a change
      if (
        recent.some((item) => item.system_lower === systemNameLower && sameFactionStates(item, messageFaction, update))
      ) {
        update.doUpdate = false
        update.doUpdateTime = false
      }
    }
    return update
  }

  // --- Stations

  async #trackDock(raw: Record<string, unknown>, header: unknown): Promise<void> {
    const message = await this.checkMessageDock(raw, header)
    const serviceArray = message.StationServices.map((service) => ({
      name: service,
      name_lower: service.toLowerCase(),
    }))
    const data = this.#data
    const marketId = String(message.MarketID)
    await data.inTransaction(async () => {
      const system = await data.findSystemByAddress(String(message.SystemAddress))
      const faction = await data.findFactionByName(message.StationFaction.Name.toLowerCase())
      // Stations are stored only in systems, and with owners, that the database knows
      if (!system || !faction) {
        throw new MessageRejected(
          'station-system-or-faction-unknown',
          `System or faction for station not present: ${message.StarSystem}`,
        )
      }
      const station =
        (await data.findStationByMarketId(marketId)) ??
        // A station seen for the first time starts as a basic record
        (await data.saveStation(marketId, {
          name: message.StationName,
          name_lower: message.StationName.toLowerCase(),
          market_id: marketId,
          system: message.StarSystem,
          system_lower: message.StarSystem.toLowerCase(),
          system_id: system._id,
          economy: message.StationEconomy,
          all_economies: message.StationEconomies.map((economy) => ({
            name: economy.Name,
            proportion: economy.Proportion,
          })),
          distance_from_star: message.DistFromStarLS,
        }))
      await this.#saveStation(message, station, faction, serviceArray)
    })
  }

  /** Update the station record (and its history when something changed), unless it has newer data. */
  async #saveStation(
    message: DockMessage,
    station: StationRecord,
    faction: FactionRecord,
    serviceArray: StationService[],
  ): Promise<void> {
    const data = this.#data
    const marketId = String(message.MarketID)
    const messageTime = new Date(message.timestamp)

    // Sets the market_id and all_economies for stations that don't have them yet
    if (!station.market_id || !station.all_economies) {
      station.market_id = marketId
      station.all_economies = message.StationEconomies.map((economy) => ({
        name: economy.Name,
        proportion: economy.Proportion,
      }))
    }

    // Disregard old messages but accept basic records created without an updated time
    if (station.updated_at && station.updated_at >= messageTime) return

    // A renamed station: same market id and system, new name. Keep the old name as an alias.
    station.name_aliases ??= []
    let nameIsDifferent = false
    if (
      station.market_id === marketId &&
      station.system_lower === message.StarSystem.toLowerCase() &&
      station.name !== message.StationName
    ) {
      const { name, name_lower: nameLower } = station
      if (!station.name_aliases.some((alias) => alias.name === name && alias.name_lower === nameLower)) {
        station.name_aliases.push({ name, name_lower: nameLower })
      }
      station.name = message.StationName
      station.name_lower = message.StationName.toLowerCase()
      nameIsDifferent = true
    }

    // A distance of 0 counts as missing too
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
    if (!station.distance_from_star) station.distance_from_star = message.DistFromStarLS

    let history: StationHistoryEntry | null = null
    if (
      station.government !== message.StationGovernment.toLowerCase() ||
      station.allegiance !== message.StationAllegiance.toLowerCase() ||
      station.state !== message.StationFaction.FactionState.toLowerCase() ||
      station.controlling_minor_faction !== message.StationFaction.Name.toLowerCase() ||
      station.type !== message.StationType.toLowerCase() ||
      nameIsDifferent ||
      !sameEntries(station.services, serviceArray, 'name_lower')
    ) {
      const timeNow = this.now()
      const recent = await data.stationHistoryBetween(
        station._id,
        new Date(timeNow - HISTORY_WINDOW_MS),
        new Date(timeNow),
      )
      if (differsFromStationHistory(message, recent, serviceArray)) {
        station.government = message.StationGovernment
        station.allegiance = message.StationAllegiance
        station.state = message.StationFaction.FactionState
        station.type = message.StationType
        station.controlling_minor_faction_cased = message.StationFaction.Name
        station.controlling_minor_faction = message.StationFaction.Name
        station.controlling_minor_faction_id = faction._id
        station.services = serviceArray
        station.updated_at = messageTime
        history = {
          updated_at: messageTime,
          updated_by: this.source,
          type: message.StationType,
          government: message.StationGovernment,
          allegiance: message.StationAllegiance,
          state: message.StationFaction.FactionState,
          controlling_minor_faction_cased: message.StationFaction.Name,
          controlling_minor_faction: message.StationFaction.Name,
          controlling_minor_faction_id: faction._id,
          services: serviceArray,
          station_id: station._id,
          station_name: station.name,
          station_name_lower: station.name_lower,
        }
      }
    } else {
      // Nothing changed: just record that the data is current
      station.updated_at = messageTime
    }

    await data.saveStation(marketId, station)
    if (history) await data.insertStationHistory(history)
  }
}
