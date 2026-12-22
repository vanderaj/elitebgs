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

// Systems: the current-state record and its history.

import type {
  PowerplayValues,
  SystemConflict,
  SystemFactionRef,
  SystemHistoryEntry,
  SystemRecord,
} from '../data/records.ts'
import type { JumpMessage } from '../eddn/messages.ts'
import type { PowerplayMessageFields } from '../spansh/convert.ts'
import { differsFromSystemHistory, recentWindow, sameEntries } from './compare.ts'
import type { JournalContext } from './context.ts'

/** The PowerPlay values a message reports, all cleared when it has none (the system is outside PowerPlay). */
export function powerplayOf(message: PowerplayMessageFields, time: Date): PowerplayValues {
  return {
    controlling_power: message.ControllingPower ?? null,
    powers: message.Powers ?? [],
    powerplay_state: message.PowerplayState ?? null,
    powerplay_control_progress: message.PowerplayStateControlProgress ?? null,
    powerplay_reinforcement: message.PowerplayStateReinforcement ?? null,
    powerplay_undermining: message.PowerplayStateUndermining ?? null,
    powerplay_conflict_progress: (message.PowerplayConflictProgress ?? []).map((p) => ({
      power: p.Power,
      progress: p.ConflictProgress,
    })),
    powerplay_updated_at: time,
  }
}

/** Coordinates as the game stores them: multiples of 1/32 ly. */
export function correctCoordinates(value: number): number {
  return Math.round(value * 32) / 32
}

/** The system the message is about, created as a basic record if it is new. */
export async function findOrCreateSystem({ data }: JournalContext, message: JumpMessage): Promise<SystemRecord> {
  const systemAddress = String(message.SystemAddress)
  return (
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
  )
}

/**
 * Update the system record (and its history when something changed), unless it has newer
 * data. Returns the saved record, or undefined when the message was older than it.
 */
export async function saveSystem(
  { data, now, source }: JournalContext,
  message: JumpMessage,
  system: SystemRecord,
  factionArray: SystemFactionRef[],
  conflictsArray: SystemConflict[],
): Promise<SystemRecord | undefined> {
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

  // PowerPlay is current values only (no history): the newest message's values stand
  Object.assign(system, powerplayOf(message, messageTime))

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
    const { from, to } = recentWindow(now())
    const recent = await data.systemHistoryBetween(system._id, from, to)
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
        updated_by: source,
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
