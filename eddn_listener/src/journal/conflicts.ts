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
// own side. The asset at stake is linked when the database knows it: a station, or else an
// installation. A stake that isn't a known station is recorded as an installation, owned by
// the side whose stake it is (each side stakes an asset of its own).

import type { FactionId, InstallationId, InstallationRow, StationId, SystemId } from '@elitebgs/db'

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

/** The assets at stake in a system's conflicts that the database knows. */
export interface StakeAssets {
  stations: readonly StationRecord[]
  installations: readonly InstallationRow[]
}

/**
 * The stations at stake in the system's conflicts, and installations for the other stakes:
 * each one is recorded (or its sighting added to), with the side staking it as its owner. A
 * stake can also be a station nobody has visited yet: once one is stored with that name, the
 * station is what later conflicts link to, and the website and API leave the installation out
 * (it stays, so the history entries that link to it still resolve).
 */
export async function findAssetsAtStake(
  { data }: JournalContext,
  message: JumpMessage,
  systemId: SystemId,
  factions: readonly FactionRecord[],
): Promise<StakeAssets> {
  const sides = message.Conflicts.flatMap((conflict) => [conflict.Faction1, conflict.Faction2]).filter(
    (side) => side.Stake !== '',
  )
  const stations = await data.findStationsInSystem(
    systemId,
    sides.map((side) => side.Stake.toLowerCase()),
  )
  const installations: InstallationRow[] = []
  for (const side of sides) {
    const stakeLower = side.Stake.toLowerCase()
    if (stations.some((station) => station.name_lower === stakeLower)) continue
    if (installations.some((installation) => installation.name_lower === stakeLower)) continue
    installations.push(
      await data.sightInstallation({
        systemId,
        name: side.Stake,
        seenIn: 'conflict',
        time: message.timestamp,
        owner: factionIdFor(factions, side.Name),
      }),
    )
  }
  return { stations, installations }
}

/** The station or installation a stake names, as a conflict side's ids. */
function stakeIds(
  assets: StakeAssets,
  systemId: SystemId | null,
  stake: string,
): { station_id: StationId | null; installation_id?: InstallationId } {
  const stakeLower = stake.toLowerCase()
  const station = assets.stations.find(
    (dbStation) => (systemId === null || dbStation.system_id === systemId) && dbStation.name_lower === stakeLower,
  )
  if (station) return { station_id: station._id }
  const installation = stakeLower === '' ? undefined : assets.installations.find((i) => i.name_lower === stakeLower)
  return installation ? { station_id: null, installation_id: installation._id } : { station_id: null }
}

/** The system's conflicts, as stored on the system record. */
export function systemConflicts(
  message: JumpMessage,
  factions: readonly FactionRecord[],
  assets: StakeAssets,
  systemId: SystemId,
): SystemConflict[] {
  return message.Conflicts.map((conflict) => ({
    type: conflict.WarType,
    status: conflict.Status,
    faction1: {
      faction_id: factionIdFor(factions, conflict.Faction1.Name),
      name: conflict.Faction1.Name,
      name_lower: conflict.Faction1.Name.toLowerCase(),
      ...stakeIds(assets, systemId, conflict.Faction1.Stake),
      stake: conflict.Faction1.Stake,
      stake_lower: conflict.Faction1.Stake.toLowerCase(),
      days_won: conflict.Faction1.WonDays,
    },
    faction2: {
      faction_id: factionIdFor(factions, conflict.Faction2.Name),
      name: conflict.Faction2.Name,
      name_lower: conflict.Faction2.Name.toLowerCase(),
      ...stakeIds(assets, systemId, conflict.Faction2.Stake),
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
  assets: StakeAssets,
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
    return {
      type: conflict.WarType,
      status: conflict.Status,
      opponent_name: opponent,
      opponent_name_lower: opponent.toLowerCase(),
      opponent_faction_id: factionIdFor(factions, opponent),
      ...stakeIds(assets, null, stake),
      stake,
      stake_lower: stake.toLowerCase(),
      days_won: own.WonDays,
    }
  })
}
