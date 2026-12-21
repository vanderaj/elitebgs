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

// Factions: their records, their presence in the system (written one system at a time), and
// their history there, including a `left` entry when a faction leaves.

import type { SystemId } from '@elitebgs/db'

import type {
  FactionHistoryEntry,
  FactionRecord,
  StationRecord,
  SystemFactionRef,
  SystemRecord,
} from '../data/records.ts'
import type { JumpMessage, MessageFaction } from '../eddn/messages.ts'
import { recentWindow, sameFactionStates, type FactionStates } from './compare.ts'
import { factionConflicts, factionIdFor } from './conflicts.ts'
import type { JournalContext } from './context.ts'

/** The faction's states in one system, as a message gives them, and whether to store them. */
interface FactionUpdate extends FactionStates {
  /** Write a history entry and the presence */
  doUpdate: boolean
  /** Set the presence's time even when nothing else changed */
  doUpdateTime: boolean
  /** The newest recent history entry, when the history was read */
  lastHistoryRecord: FactionHistoryEntry | null
}

/** The message's factions, created as basic records where they are new, in the message's order. */
export async function findOrCreateFactions(
  { data }: JournalContext,
  message: JumpMessage,
  systemId: SystemId,
): Promise<FactionRecord[]> {
  // One at a time: a transaction is one connection, which runs one query at a time
  const factions: FactionRecord[] = []
  for (const messageFaction of message.Factions) {
    const nameLower = messageFaction.Name.toLowerCase()
    const faction =
      (await data.findFactionForSystem(nameLower, systemId)) ??
      (await data.saveFaction(nameLower, {
        name: messageFaction.Name,
        name_lower: nameLower,
        government: messageFaction.Government,
        allegiance: messageFaction.Allegiance,
      }))
    factions.push(faction)
  }
  return factions
}

/** The system record's list of its factions. */
export function systemFactionRefs(message: JumpMessage, factions: readonly FactionRecord[]): SystemFactionRef[] {
  return message.Factions.map((faction) => ({
    name: faction.Name,
    name_lower: faction.Name.toLowerCase(),
    faction_id: factionIdFor(factions, faction.Name),
  }))
}

/** Update the factions' presences in the system (and their history), and record those that left. */
export async function saveFactions(
  context: JournalContext,
  message: JumpMessage,
  factions: FactionRecord[],
  stations: StationRecord[],
  system: SystemRecord,
): Promise<void> {
  const { data, source } = context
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
      updated_by: source,
      system: message.StarSystem,
      system_lower: systemNameLower,
      system_id: system._id,
      faction_id: faction._id,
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
    const presence = presences.find((p) => p.system_id === system._id)
    const presenceUpdatedAt = presence?.updated_at ?? null
    // Ignore old data. No presence (or no time) in this system yet means the message is new
    // information for it: the faction's own updated_at comes from other systems, and the
    // system record's time has already ruled out stale messages.
    if (presenceUpdatedAt && presenceUpdatedAt >= messageTime) continue

    const messageFaction = message.Factions.find((f) => f.Name.toLowerCase() === faction.name_lower)
    if (!messageFaction) throw new Error(`Faction ${faction.name} is not in the message`)
    await updateAffiliation(context, faction, messageFaction, messageTime)
    const update = await factionUpdate(context, messageFaction, faction, message, factions, stations, system)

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
        if (presences.some((p) => p.system_id === last.system_id)) {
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
        updated_by: source,
        system: message.StarSystem,
        system_lower: systemNameLower,
        system_id: system._id,
        faction_id: faction._id,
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

/**
 * A faction's allegiance and government are the same in every system, and can change (a faction
 * leaving the Federation to become independent, say). Take them from a message newer than
 * anything known about the faction, so that an older message from another system can't undo the
 * change. Must run before the presence update, which moves the faction's updated_at on.
 */
async function updateAffiliation(
  { data }: JournalContext,
  faction: FactionRecord,
  messageFaction: MessageFaction,
  messageTime: Date,
): Promise<void> {
  if (faction.updated_at && faction.updated_at >= messageTime) return
  // A value the message leaves out keeps the stored one
  const government = messageFaction.Government?.toLowerCase() ?? faction.government
  const allegiance = messageFaction.Allegiance?.toLowerCase() ?? faction.allegiance
  if (faction.government === government && faction.allegiance === allegiance) return
  await data.saveFaction(faction.name_lower, { government, allegiance })
  faction.government = government
  faction.allegiance = allegiance
}

/** The faction's states in this system from the message, and whether to store them. */
async function factionUpdate(
  { data, now }: JournalContext,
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

  const update: FactionUpdate = {
    activeStates,
    pendingStates,
    recoveringStates,
    conflicts: factionConflicts(message, dbFaction.name_lower, factions, stations),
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
    const { from, to } = recentWindow(now())
    const recent = await data.factionHistoryBetween(dbFaction._id, system._id, from, to)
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
