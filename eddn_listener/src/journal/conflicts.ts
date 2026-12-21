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

// Conflicts (wars and elections) in a system: as the system lists them, and each faction's
// own side. The station at stake is linked when the database knows it.

import type { FactionId, StationId, SystemId } from '@elitebgs/db'

import type { FactionConflict, FactionRecord, StationRecord, SystemConflict } from '../data/records.ts'
import type { JumpMessage } from '../eddn/messages.ts'
import type { JournalContext } from './context.ts'

/** The id of a faction among those the message lists for the system. */
export function factionIdFor(factions: readonly FactionRecord[], name: string): FactionId {
  const nameLower = name.toLowerCase()
  const faction = factions.find((dbFaction) => dbFaction.name_lower === nameLower)
  if (!faction) throw new Error(`Faction ${name} is not among the system's factions`)
  return faction._id
}

/** The stations at stake in the system's conflicts, where the database knows them. */
export function findStationsAtStake(
  { data }: JournalContext,
  message: JumpMessage,
  systemId: SystemId,
): Promise<StationRecord[]> {
  const stationsAtStake = message.Conflicts.flatMap((conflict) => [
    conflict.Faction1.Stake.toLowerCase(),
    conflict.Faction2.Stake.toLowerCase(),
  ])
  return data.findStationsInSystem(systemId, stationsAtStake)
}

/** The system's conflicts, as stored on the system record. */
export function systemConflicts(
  message: JumpMessage,
  factions: readonly FactionRecord[],
  stations: readonly StationRecord[],
  systemId: SystemId,
): SystemConflict[] {
  const stationIdFor = (stake: string): StationId | null =>
    stations.find((dbStation) => dbStation.system_id === systemId && dbStation.name_lower === stake.toLowerCase())
      ?._id ?? null
  return message.Conflicts.map((conflict) => ({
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
}

/** One faction's side of each conflict it takes part in, as stored on its presence. */
export function factionConflicts(
  message: JumpMessage,
  nameLower: string,
  factions: readonly FactionRecord[],
  stations: readonly StationRecord[],
): FactionConflict[] {
  return message.Conflicts.filter(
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
}
