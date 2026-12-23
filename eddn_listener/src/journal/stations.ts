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

// Stations (Docked and ApproachSettlement messages): the current-state record and its history.
// Stations are stored only in systems, and with owners, that the database already knows.
// ApproachSettlement has no station type or distance: the stored ones are kept, and a station
// first seen that way has neither until someone docks there.

import type { FactionRecord, StationHistoryEntry, StationRecord, StationService } from '../data/records.ts'
import type { StationMessage } from '../eddn/messages.ts'
import { differsFromStationHistory, recentWindow, sameEntries } from './compare.ts'
import type { JournalContext } from './context.ts'
import { MessageRejected } from './rejections.ts'

const MEGASHIP = 'MegaShip'

/** The station's services as stored. */
export function stationServices(message: StationMessage): StationService[] {
  return message.StationServices.map((service) => ({
    name: service,
    name_lower: service.toLowerCase(),
  }))
}

/**
 * The station the message is about (created as a basic record if it is new) and its owner.
 * Rejects the message when the database doesn't know the system or the owning faction.
 */
export async function findOrCreateStation(
  { data }: JournalContext,
  message: StationMessage,
): Promise<{ station: StationRecord; faction: FactionRecord }> {
  const marketId = String(message.MarketID)
  const system = await data.findSystemByAddress(String(message.SystemAddress))
  const ownerLower = message.StationFaction.Name.toLowerCase()
  if (system && message.StationType === MEGASHIP) {
    // A megaship is a BGS asset only when a faction of its own system owns it: those don't
    // move (Dionysus, Dove Enigma, the Colonia bridge ships). Stronghold carriers (a power's),
    // detention ships and The Gnosis (Canonn Gnosis Division, never in its system's list) aren't.
    const owner = await data.findFactionForSystem(ownerLower, system._id)
    if (!owner?.faction_presence?.length) {
      throw new MessageRejected('megaship', `Megaship not owned by a faction of its system: ${message.StarSystem}`)
    }
  }
  const faction = await data.findFactionByName(ownerLower)
  if (!system || !faction) {
    throw new MessageRejected(
      'station-system-or-faction-unknown',
      `System or faction for station not present: ${message.StarSystem}`,
    )
  }
  const known = await data.findStationByMarketId(marketId)
  if (known) return { station: known, faction }
  // A station seen for the first time starts as a basic record
  const station = await data.saveStation(marketId, {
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
    distance_from_star: message.DistFromStarLS ?? undefined,
  })
  return { station, faction }
}

/** Update the station record (and its history when something changed), unless it has newer data. */
export async function saveStation(
  { data, now, source }: JournalContext,
  message: StationMessage,
  station: StationRecord,
  faction: FactionRecord,
  serviceArray: StationService[],
): Promise<void> {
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
  if (!station.distance_from_star && message.DistFromStarLS !== null) {
    station.distance_from_star = message.DistFromStarLS
  }
  // The message's type, or the stored one when it doesn't say
  const type = message.StationType ?? station.type

  let history: StationHistoryEntry | null = null
  if (
    station.government !== message.StationGovernment.toLowerCase() ||
    station.allegiance !== message.StationAllegiance.toLowerCase() ||
    station.state !== message.StationFaction.FactionState.toLowerCase() ||
    station.controlling_minor_faction !== message.StationFaction.Name.toLowerCase() ||
    station.type !== type?.toLowerCase() ||
    nameIsDifferent ||
    !sameEntries(station.services, serviceArray, 'name_lower')
  ) {
    const { from, to } = recentWindow(now())
    const recent = await data.stationHistoryBetween(station._id, from, to)
    if (differsFromStationHistory(message, type, recent, serviceArray)) {
      station.government = message.StationGovernment
      station.allegiance = message.StationAllegiance
      station.state = message.StationFaction.FactionState
      if (type !== undefined) station.type = type
      station.controlling_minor_faction_cased = message.StationFaction.Name
      station.controlling_minor_faction = message.StationFaction.Name
      station.controlling_minor_faction_id = faction._id
      station.services = serviceArray
      station.updated_at = messageTime
      history = {
        updated_at: messageTime,
        updated_by: source,
        type,
        government: message.StationGovernment,
        allegiance: message.StationAllegiance,
        state: message.StationFaction.FactionState,
        controlling_minor_faction_cased: message.StationFaction.Name,
        controlling_minor_faction: message.StationFaction.Name,
        controlling_minor_faction_id: faction._id,
        services: serviceArray,
        station_id: station._id,
      }
    }
  } else {
    // Nothing changed: just record that the data is current
    station.updated_at = messageTime
  }

  await data.saveStation(marketId, station)
  if (history) await data.insertStationHistory(history)
}
