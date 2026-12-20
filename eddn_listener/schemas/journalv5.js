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

'use strict'

const _ = require('lodash')
const semver = require('semver')
const mongoose = require('mongoose')

const bugsnagCaller = require('../bugsnag').bugsnagCaller

const ebgsFactionsV5Model = require('../models/ebgs_factions_v5')
const ebgsSystemsV5Model = require('../models/ebgs_systems_v5')
const ebgsStationsV5Model = require('../models/ebgs_stations_v5')
const ebgsHistoryFactionV5Model = require('../models/ebgs_history_faction_v5')
const ebgsHistorySystemV5Model = require('../models/ebgs_history_system_v5')
const ebgsHistoryStationV5Model = require('../models/ebgs_history_station_v5')

const configModel = require('../models/configs')

const nonBGSFactions = require('../nonBGSFactions')

/**
 * An EDDN message the listener deliberately ignores (old or unknown software, fleet
 * carriers, non-BGS factions...). Expected and frequent, so counted rather than reported.
 */
class MessageRejected extends Error {
  constructor(reason, message) {
    super(message)
    this.name = 'MessageRejected'
    this.reason = reason
  }
}

// Rejections since startup, by reason (shown by the listener's /health endpoint)
const rejections = {}
// Messages that failed with an unexpected error (not a rejection); the importer reports it
const failures = { count: 0 }

module.exports = Journal
module.exports.MessageRejected = MessageRejected
module.exports.rejections = rejections
module.exports.failures = failures

function Journal() {
  // The current time in ms. Tests replace it to replay old messages as if they were live.
  this.now = () => Date.now()

  // Recorded as updated_by in history. The Spansh importer sets 'Spansh'.
  this.source = 'EDDN'
  // A trusted source (the Spansh importer) skips the EDDN software checks; the timestamp
  // check still applies.
  this.trustedSource = false

  this.schemaId = [
    // "http://schemas.elite-markets.net/eddn/journal/1",
    'https://eddn.edcd.io/schemas/journal/1',
    // "https://eddn.edcd.io/schemas/journal/1/test"
  ]

  // Run fn in a transaction. Messages are processed concurrently, so two of them can try
  // to create the same new system, faction or station; the unique indexes make the second
  // fail with a duplicate key error, and a retry then finds the record the first created.
  this.inTransaction = async (fn, attempts = 3) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await mongoose.connection.transaction(fn)
      } catch (err) {
        if (err?.code !== 11000 || attempt >= attempts) throw err
      }
    }
  }

  this.trackSystem = async (message, header) => {
    // Game versions below 4 (or none) come from the separate Legacy galaxy or from
    // clients too old to say: their BGS data doesn't belong with the live galaxy's.
    if (!header.gameversion || !(parseFloat(header.gameversion) >= 4)) {
      rejections['legacy-game-version'] = (rejections['legacy-game-version'] ?? 0) + 1
      return
    }
    if (message.event === 'FSDJump' || message.event === 'Location' || message.event === 'CarrierJump') {
      try {
        // Check if the message is well formed
        await this.checkMessageJump(message, header)

        // Filter out factions that don't contribute to the BGS
        message.Factions = message.Factions.filter((faction) => {
          return nonBGSFactions.indexOf(faction.Name) === -1
        })
        // No BGS without minor factions, nor in systems run from a prison megaship (government
        // Prison, controlled by e.g. the Independent Detention Foundation). A non-BGS faction in
        // control is not enough on its own: the Pilots' Federation runs Shinrarta Dezhra.
        if (message.Factions.length === 0 || message.SystemGovernment.toLowerCase() === '$government_prison;') {
          throw new MessageRejected('no-bgs-factions', 'System has no BGS factions')
        }
        await this.inTransaction(async () => {
          // First get the system from the db which matches the system address
          let system = await ebgsSystemsV5Model
            .findOne({
              system_address: message.SystemAddress,
            })
            .lean()
          if (!system) {
            // If no system with the system address is found, create a basic system
            system = await this.setSystemRecord(message.SystemAddress, {
              name: message.StarSystem,
              name_lower: message.StarSystem.toLowerCase(),
              system_address: message.SystemAddress,
              x: this.correctCoordinates(message.StarPos[0]),
              y: this.correctCoordinates(message.StarPos[1]),
              z: this.correctCoordinates(message.StarPos[2]),
              primary_economy: message.SystemEconomy,
              secondary_economy: message.SystemSecondEconomy,
            })
          }

          // Get the faction records next
          // One at a time: MongoDB doesn't support parallel operations in a transaction, and a
          // retry started while a sibling is still running fails with ConflictingOperationInProgress
          let factions = []
          for (const messageFaction of message.Factions) {
            // First try to get the faction data
            let factionNameLower = messageFaction.Name.toLowerCase()
            let faction = await this.getFactionForSystem(factionNameLower, system._id)
            if (!faction) {
              // If no faction with the name is found, create a basic faction
              faction = await this.setFactionRecord(factionNameLower, {
                name: messageFaction.Name,
                name_lower: factionNameLower,
                government: messageFaction.Government,
                allegiance: messageFaction.Allegiance,
              })
            }
            factions.push(faction)
          }

          // Generate the faction array that needs to be inserted
          let factionArray = message.Factions.map((faction) => {
            return {
              name: faction.Name,
              name_lower: faction.Name.toLowerCase(),
              faction_id: factions.find((dbfaction) => {
                return dbfaction.name_lower === faction.Name.toLowerCase()
              })._id,
            }
          })

          // Get the list of stations that are at stake in an ongoing conflict
          let stationsAtStake = _.flatten(
            message.Conflicts.map((conflict) => {
              return [conflict.Faction1.Stake.toLowerCase(), conflict.Faction2.Stake.toLowerCase()]
            }),
          )
          // Get the station records of the stations that are at stake
          let stations = await ebgsStationsV5Model
            .find({
              name_lower: {
                $in: stationsAtStake,
              },
              system_id: {
                $in: [system._id],
              },
            })
            .lean()

          // Generate the conflicts array that needs to be inserted
          let conflictsArray = message.Conflicts.map((conflict) => {
            return {
              type: conflict.WarType,
              status: conflict.Status,
              faction1: {
                faction_id: factions.find((dbFaction) => {
                  return dbFaction.name_lower === conflict.Faction1.Name.toLowerCase()
                })._id,
                name: conflict.Faction1.Name,
                name_lower: conflict.Faction1.Name.toLowerCase(),
                station_id: _.get(
                  stations.find((dbStation) => {
                    return (
                      dbStation.system_id.equals(system._id) &&
                      dbStation.name_lower === conflict.Faction1.Stake.toLowerCase()
                    )
                  }),
                  '_id',
                  null,
                ), // Get the station id of the station if it exists in db else null
                stake: conflict.Faction1.Stake,
                stake_lower: conflict.Faction1.Stake.toLowerCase(),
                days_won: conflict.Faction1.WonDays,
              },
              faction2: {
                faction_id: factions.find((dbFaction) => {
                  return dbFaction.name_lower === conflict.Faction2.Name.toLowerCase()
                })._id,
                name: conflict.Faction2.Name,
                name_lower: conflict.Faction2.Name.toLowerCase(),
                station_id: _.get(
                  stations.find((dbStation) => {
                    return (
                      dbStation.system_id.equals(system._id) &&
                      dbStation.name_lower === conflict.Faction2.Stake.toLowerCase()
                    )
                  }),
                  '_id',
                  null,
                ),
                stake: conflict.Faction2.Stake,
                stake_lower: conflict.Faction2.Stake.toLowerCase(),
                days_won: conflict.Faction2.WonDays,
              },
            }
          })
          let returnedSystem = await this.formAndSetSystemRecord(message, system, factionArray, conflictsArray)
          // The above function returns undefined when the system already has newer data.
          // Then the message's factions are stale too: updating them from it would remove
          // factions that have arrived since, or add back ones that have left.
          if (returnedSystem) {
            system = returnedSystem
            await this.formAndSetFactionRecord(message, factions, stations, system)
          }
        })
      } catch (err) {
        if (err instanceof MessageRejected) {
          rejections[err.reason] = (rejections[err.reason] ?? 0) + 1
        } else {
          failures.count++
          bugsnagCaller(err, {
            metaData: {
              message: message,
            },
          })
        }
      }
    }
    if (message.event === 'Docked' || (message.event === 'Location' && message.Docked)) {
      try {
        // Check if the message is well formed
        await this.checkMessageDock(message, header)

        // Create the array to store the station services
        let serviceArray = message.StationServices.map((service) => {
          return {
            name: service,
            name_lower: service.toLowerCase(),
          }
        })
        await this.inTransaction(async () => {
          // First, try to get the system record for this station which matches the system address
          let system = await ebgsSystemsV5Model
            .findOne({
              system_address: message.SystemAddress,
            })
            .lean()
          // Try to get the faction record for the station owner
          let faction = await ebgsFactionsV5Model
            .findOne({
              name_lower: message.StationFaction.Name.toLowerCase(),
            })
            .lean()

          // If the system or faction for this station doesn't exist in the db yet, don't proceed
          if (!system || !faction) {
            throw new MessageRejected(
              'station-system-or-faction-unknown',
              'System or faction for station not present: ' + message.StarSystem,
            )
          }

          // Get the station from the db which matches the market id
          let station = await ebgsStationsV5Model
            .findOne({
              market_id: message.MarketID,
            })
            .lean()

          if (!station) {
            // If no station with the market id us found, create a basic station
            station = await this.setStationRecord(message.MarketID, {
              name: message.StationName,
              name_lower: message.StationName.toLowerCase(),
              market_id: message.MarketID,
              system: message.StarSystem,
              system_lower: message.StarSystem.toLowerCase(),
              system_id: system._id,
              economy: message.StationEconomy,
              all_economies: message.StationEconomies.map((economy) => {
                return {
                  name: economy.Name,
                  proportion: economy.Proportion,
                }
              }),
              distance_from_star: message.DistFromStarLS,
            })
          }
          await this.formAndSetStationRecord(message, station, faction, serviceArray)
        })
      } catch (err) {
        if (err instanceof MessageRejected) {
          rejections[err.reason] = (rejections[err.reason] ?? 0) + 1
        } else {
          failures.count++
          bugsnagCaller(err, {
            metaData: {
              message: message,
            },
          })
        }
      }
    }
  }

  this.formAndSetSystemRecord = async (message, system, factionArray, conflictsArray) => {
    // Check if all the parameters are valid
    if (message && system && factionArray.length > 0 && conflictsArray) {
      // Get the faction id of the controlling faction
      let controllingFactionId = _.get(
        factionArray.find((currentFaction) => {
          return currentFaction.name_lower === message.SystemFaction.Name.toLowerCase()
        }),
        'faction_id',
        null,
      )

      // Sets the system_address and secondary economy for systems that don't have them yet
      if (!system.system_address || !system.secondary_economy) {
        system.system_address = message.SystemAddress
        system.secondary_economy = message.SystemSecondEconomy
      } // Todo: Remove this once issue #177 is resolved

      // Disregard old messages but accept basic records created without an updated time
      if (!system.updated_at || system.updated_at < new Date(message.timestamp)) {
        // First handle aliasing of system name changes
        // Set an empty array for the system aliases if none exists
        if (!system.name_aliases) {
          system.name_aliases = []
        }

        let nameIsDifferent = false

        if (
          system.system_address === message.SystemAddress.toString() &&
          system.x === this.correctCoordinates(message.StarPos[0]) &&
          system.y === this.correctCoordinates(message.StarPos[1]) &&
          system.z === this.correctCoordinates(message.StarPos[2]) &&
          system.name !== message.StarSystem
        ) {
          // If the incoming system has the same address and location but the name is different
          // push the current name into the aliases list
          if (
            !system.name_aliases.find((alias) => alias.name === system.name && alias.name_lower === system.name_lower)
          ) {
            // Check if the alias already exists
            // Solves an edge case where cached data of the name before renaming comes in
            // Also can handle if a system is renamed back to its original name
            // Essentially it keeps the array unique
            system.name_aliases.push({
              name: system.name,
              name_lower: system.name_lower,
            })
          }
          system.name = message.StarSystem
          system.name_lower = message.StarSystem.toLowerCase()
          nameIsDifferent = true
        }

        let historyObject = {}
        // Check if the incoming details are the same as existing main record details
        if (
          system.government !== message.SystemGovernment.toLowerCase() ||
          system.allegiance !== message.SystemAllegiance.toLowerCase() ||
          system.state !== message.SystemFaction.FactionState.toLowerCase() ||
          system.security !== message.SystemSecurity.toLowerCase() ||
          system.population !== message.Population ||
          system.controlling_minor_faction !== message.SystemFaction.Name.toLowerCase() ||
          !system.conflicts ||
          nameIsDifferent ||
          !_.isEqual(
            _.sortBy(system.conflicts, ['faction1.name_lower']),
            _.sortBy(conflictsArray, ['faction1.name_lower']),
          ) ||
          !_.isEqual(_.sortBy(system.factions, ['name_lower']), _.sortBy(factionArray, ['name_lower']))
        ) {
          let timeNow = this.now()
          // Get all history records which are less than 48 hours old
          let systemHistory = await ebgsHistorySystemV5Model
            .find({
              system_id: system._id,
              updated_at: {
                $lte: new Date(timeNow),
                $gte: new Date(timeNow - 172800000),
              },
            })
            .sort({ updated_at: -1 })
            .lean()
          // Check if the incoming details is the same as any record present in the last 2 days
          // This prevents caching issues
          if (this.checkSystemWHistory(message, systemHistory, factionArray, conflictsArray)) {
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
            system.updated_at = message.timestamp

            historyObject = {
              updated_at: message.timestamp,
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
          // Just update the time if the incoming data is the same as the last recorded data
          system.updated_at = message.timestamp
        }

        let systemRecord = await this.setSystemRecord(message.SystemAddress, system)
        if (!_.isEmpty(historyObject)) {
          // Update the history only when the object is not empty
          await this.setSystemHistory(historyObject)
        }
        return systemRecord
      }
    } else {
      throw new Error(
        'Invalid parameters for formAndSetSystemRecord: ' +
          JSON.stringify({
            message,
            system,
            factionArray,
            conflictsArray,
          }),
      )
    }
  }

  this.formAndSetFactionRecord = async (message, factions, stations, system) => {
    // Check if all the parameters are valid
    if (message && system && factions.length > 0 && stations) {
      // Get all factions from the db which has the current system as a presence system
      // Names only: a faction that has left is removed with $pull, without reading its presences
      let allFactionsPresentInSystemDB = await ebgsFactionsV5Model
        .find({
          faction_presence: {
            $elemMatch: { system_id: system._id },
          },
        })
        .select({ _id: 1, name: 1, name_lower: 1 })
        .lean()

      // Get the difference between the factions present initially vs in the message
      // These factions needs to be removed
      let toRemove = _.differenceWith(allFactionsPresentInSystemDB, factions, (existingInDB, fetchedByMessages) => {
        return existingInDB.name_lower === fetchedByMessages.name_lower
      })

      // To remove are those factions which are not present in this system anymore
      // Such factions need to be updated too
      // Todo: This doesnt take into consideration old and cached records
      for (let factionObject of toRemove) {
        // Remove the current system from the faction presence list of this faction
        await this.removeFactionPresence(factionObject.name_lower, message.StarSystem.toLowerCase(), message.timestamp)
        // and record that it left, so its history in this system ends here
        await this.setFactionHistory({
          updated_at: message.timestamp,
          updated_by: this.source,
          system: message.StarSystem,
          system_lower: message.StarSystem.toLowerCase(),
          system_id: system._id,
          faction_id: factionObject._id,
          faction_name: factionObject.name,
          faction_name_lower: factionObject.name_lower,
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

      // All factions are already created, either earlier or in their basic form above so we need to update them
      for (let factionObject of factions) {
        // The faction_presence can be null if created as basic
        if (!factionObject.faction_presence) {
          factionObject.faction_presence = []
        }
        // Get the last updated time of this presence record
        let factionPresenceUpdatedAt = _.get(
          factionObject.faction_presence.find((presence) => {
            return presence.system_id.equals(system._id)
          }),
          'updated_at',
          null,
        )

        let messageFaction = message.Factions.find((faction) => {
          return faction.Name.toLowerCase() === factionObject.name_lower
        })

        // No presence in this system yet: the message is new information for it. (The faction's
        // own updated_at comes from other systems and says nothing about this one; the system
        // record's time has already ruled out stale messages.)
        if (!factionPresenceUpdatedAt || factionPresenceUpdatedAt < new Date(message.timestamp)) {
          // Ignore old records but accept if the updated at is null since it might be so for a basic record
          // Decide whether to update the faction record or not
          // Also decide whether to update the main time or not
          let getDoFactionUpdate = await this.doFactionUpdate(
            messageFaction,
            factionObject,
            message,
            factions,
            stations,
            system,
          )
          let activeStates = getDoFactionUpdate.activeStates
          let pendingStates = getDoFactionUpdate.pendingStates
          let recoveringStates = getDoFactionUpdate.recoveringStates
          let conflicts = getDoFactionUpdate.conflicts
          let happiness = getDoFactionUpdate.happiness
          let doUpdate = getDoFactionUpdate.doUpdate
          let doUpdateTime = getDoFactionUpdate.doUpdateTime
          let lastHistoryRecord = getDoFactionUpdate.lastHistoryRecord
          let factionPresence
          if (doUpdate || doUpdateTime) {
            // If doUpdateTime is set to false set the updated at time
            let factionPresentSystemObject = {}
            factionPresence = factionObject.faction_presence

            // Faction presence can be null when a basic record is created
            if (!factionPresence) {
              factionPresence = []
            }

            factionPresence.forEach((factionPresenceObject, index, factionPresenceArray) => {
              if (factionPresenceObject.system_id.equals(system._id)) {
                // Iterates over all existing faction presences to create a new faction presence object for the current faction
                // This new object is then reapplied over the existing array element to update it
                factionPresentSystemObject = {
                  system_name: message.StarSystem,
                  system_name_lower: message.StarSystem.toLowerCase(),
                  system_id: system._id,
                  state: messageFaction.FactionState,
                  influence: messageFaction.Influence,
                  happiness: happiness,
                  active_states: activeStates,
                  pending_states: pendingStates,
                  recovering_states: recoveringStates,
                  conflicts: conflicts,
                  updated_at: message.timestamp,
                }
                factionPresenceArray[index] = factionPresentSystemObject
              }
            })

            // Check if a new faction presence object was initialised or not
            if (_.isEmpty(factionPresentSystemObject)) {
              // This system is not present as a presence system in db.
              // Make a new array element
              factionPresence.push({
                system_name: message.StarSystem,
                system_name_lower: message.StarSystem.toLowerCase(),
                system_id: system._id,
                state: messageFaction.FactionState,
                influence: messageFaction.Influence,
                happiness: happiness,
                active_states: activeStates,
                pending_states: pendingStates,
                recovering_states: recoveringStates,
                conflicts: conflicts,
                updated_at: message.timestamp,
              })
            }

            // Update the faction presence and time
            factionObject.updated_at = message.timestamp
            factionObject.faction_presence = factionPresence
            // Write only this system's presence: large factions are present in over a
            // thousand systems, and rewriting the whole list made every update cost that much
            await this.setFactionPresence(
              factionObject.name_lower,
              factionPresence.find((presence) => presence.system_id.equals(system._id)),
              !_.isEmpty(factionPresentSystemObject),
              message.timestamp,
            )
          } else {
            if (lastHistoryRecord.updated_at > factionPresenceUpdatedAt) {
              let factionPresentSystemObject = {}
              factionPresence = factionObject.faction_presence

              // Faction presence can be null when a basic record is created
              if (!factionPresence) {
                factionPresence = []
              }

              factionPresence.forEach((factionPresenceObject, index, factionPresenceArray) => {
                if (factionPresenceObject.system_id.equals(lastHistoryRecord.system_id)) {
                  // Iterates over all existing faction presences to create a new faction presence object for the current faction
                  // This new object is then reapplied over the existing array element to update it
                  factionPresentSystemObject = {
                    system_name: lastHistoryRecord.system,
                    system_name_lower: lastHistoryRecord.system_lower,
                    system_id: lastHistoryRecord.system_id,
                    state: lastHistoryRecord.state,
                    influence: lastHistoryRecord.influence,
                    happiness: lastHistoryRecord.happiness,
                    active_states: lastHistoryRecord.active_states,
                    pending_states: lastHistoryRecord.pending_states,
                    recovering_states: lastHistoryRecord.recovering_states,
                    conflicts: lastHistoryRecord.conflicts,
                    updated_at: lastHistoryRecord.updated_at,
                  }
                  factionPresenceArray[index] = factionPresentSystemObject
                }
              })

              factionObject.faction_presence = factionPresence
              if (!_.isEmpty(factionPresentSystemObject)) {
                await this.setFactionPresence(factionObject.name_lower, factionPresentSystemObject, true)
              }
            }
          }
          if (doUpdate) {
            let historyObject = {
              updated_at: message.timestamp,
              updated_by: this.source,
              system: message.StarSystem,
              system_lower: message.StarSystem.toLowerCase(),
              system_id: system._id,
              faction_id: factionObject._id,
              faction_name: factionObject.name,
              faction_name_lower: factionObject.name_lower,
              state: messageFaction.FactionState,
              influence: messageFaction.Influence,
              happiness: happiness,
              active_states: activeStates,
              pending_states: pendingStates,
              recovering_states: recoveringStates,
              conflicts: conflicts,
            }

            // Do the db operation for history
            await this.setFactionHistory(historyObject)
          }
        }
      }
    } else {
      throw new Error(
        'Invalid parameters for formAndSetFactionRecord: ' +
          JSON.stringify({
            message,
            factions,
            stations,
            system,
          }),
      )
    }
  }

  this.formAndSetStationRecord = async (message, station, faction, serviceArray) => {
    // Check if all the parameters are valid
    if (message && station && faction && serviceArray) {
      // Sets the market_id and all_economies for stations that don't have them yet
      if (!station.market_id || !station.all_economies) {
        station.market_id = message.MarketID
        station.all_economies = message.StationEconomies.map((economy) => {
          return {
            name: economy.Name,
            proportion: economy.Proportion,
          }
        })
      } // Todo: Remove this once issue #177 is resolved

      // Disregard old messages but accept basic records created without an updated time
      if (!station.updated_at || station.updated_at < new Date(message.timestamp)) {
        // First handle aliasing of system name changes
        // Set an empty array for the system aliases if none exists
        if (!station.name_aliases) {
          station.name_aliases = []
        }

        let nameIsDifferent = false

        if (
          station.market_id === message.MarketID &&
          station.system_lower === message.StarSystem.toLowerCase() &&
          station.name !== message.StationName
        ) {
          // If the incoming station has the same market id and system but the name is different
          // push the current name into the aliases list
          if (
            !station.name_aliases.find(
              (alias) => alias.name === station.name && alias.name_lower === station.name_lower,
            )
          ) {
            // Check if the alias already exists
            // Solves an edge case where cached data of the name before renaming comes in
            // Also can handle if a station is renamed back to its original name
            // Essentially it keeps the array unique
            station.name_aliases.push({
              name: station.name,
              name_lower: station.name_lower,
            })
          }
          station.name = message.StationName
          station.name_lower = message.StationName.toLowerCase()
          nameIsDifferent = true
        }

        let historyObject = {}

        // Temporary fix
        if (!station.distance_from_star) {
          station.distance_from_star = message.DistFromStarLS
        }
        // Check if the incoming details are the same as existing main record details
        if (
          station.government !== message.StationGovernment.toLowerCase() ||
          station.allegiance !== message.StationAllegiance.toLowerCase() ||
          station.state !== message.StationFaction.FactionState.toLowerCase() ||
          station.controlling_minor_faction !== message.StationFaction.Name.toLowerCase() ||
          station.type !== message.StationType.toLowerCase() ||
          nameIsDifferent ||
          !_.isEqual(_.sortBy(station.services, ['name_lower']), _.sortBy(serviceArray, ['name_lower']))
        ) {
          let timeNow = this.now()
          // Get all history records which are less than 48 hours old
          let stationHistory = await ebgsHistoryStationV5Model
            .find({
              station_id: station._id,
              updated_at: {
                $lte: new Date(timeNow),
                $gte: new Date(timeNow - 172800000),
              },
            })
            .sort({ updated_at: -1 })
            .lean()
          // Check if the incoming details is the same as any record present in the last 2 days
          // This prevents caching issues
          if (this.checkStationWHistory(message, stationHistory, serviceArray)) {
            station.government = message.StationGovernment
            station.allegiance = message.StationAllegiance
            station.state = message.StationFaction.FactionState
            station.type = message.StationType
            station.controlling_minor_faction_cased = message.StationFaction.Name
            station.controlling_minor_faction = message.StationFaction.Name
            station.controlling_minor_faction_id = faction._id
            station.services = serviceArray
            station.updated_at = message.timestamp

            historyObject = {
              updated_at: message.timestamp,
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
          // Just update the time if the incoming data is the same as the last recorded data
          station.updated_at = message.timestamp
        }

        await this.setStationRecord(message.MarketID, station)
        if (!_.isEmpty(historyObject)) {
          // Update the history only when the object is not empty
          await this.setStationHistory(historyObject)
        }
      }
    } else {
      throw new Error(
        'Invalid parameters for formAndSetStationRecord: ' +
          JSON.stringify({
            message,
            station,
            faction,
            serviceArray,
          }),
      )
    }
  }

  // Used in V4 FSDJump
  this.checkMessageJump = async (message, header) => {
    if (
      message.StarSystem &&
      message.SystemFaction &&
      typeof message.SystemFaction !== 'string' &&
      !(message.SystemFaction instanceof String) &&
      message.SystemAddress &&
      message.timestamp &&
      message.SystemSecurity &&
      message.SystemAllegiance &&
      message.SystemEconomy &&
      message.StarPos &&
      message.Factions &&
      message.event &&
      message.SystemGovernment
    ) {
      if (!message.SystemFaction.FactionState) {
        message.SystemFaction.FactionState = 'None'
      }
      if (!message.Population) {
        message.Population = 0
      }
      if (!message.Conflicts) {
        message.Conflicts = []
      }
      await this.checkSoftwareAndTimestamp(message, header)
    } else {
      throw new MessageRejected('invalid-message', 'Message is not valid')
    }
  }

  /**
   * Shared by FSDJump/Location/CarrierJump and Docked: reject blacklisted software,
   * versions below the configured minimum, software not on the whitelist, and
   * timestamps before 2017-10-07 or further in the future than time_offset allows.
   */
  this.checkSoftwareAndTimestamp = async (message, header) => {
    let configRecord = await configModel.findOne({}).lean()
    if (this.trustedSource) {
      return this.checkTimestamp(message, configRecord)
    }
    const matches = (patterns) => patterns.some((pattern) => new RegExp(pattern, 'i').test(header.softwareName))
    if (matches(configRecord.blacklisted_software)) {
      throw new MessageRejected('blacklisted-software', 'Message from blacklisted software ' + header.softwareName)
    }
    // Minimum versions name the software exactly (case-insensitive); names such as
    // "E:D Market Connector [Windows]" are not regular expressions.
    const minimum = configRecord.version_software.find(
      (software) => software.name.toLowerCase() === header.softwareName.toLowerCase(),
    )
    if (minimum) {
      const version = semver.coerce(header.softwareVersion)
      if (version === null) {
        throw new MessageRejected(
          'unparseable-software-version',
          'Message from unparseable version ' + header.softwareVersion + ' software ' + header.softwareName,
        )
      }
      if (semver.lt(version, semver.coerce(minimum.version))) {
        throw new MessageRejected(
          'old-software-version',
          'Message from old version ' + header.softwareVersion + ' software ' + header.softwareName,
        )
      }
    }
    if (!matches(configRecord.whitelisted_software)) {
      throw new MessageRejected(
        'not-whitelisted-software',
        'Message not from whitelisted software ' + header.softwareName,
      )
    }
    this.checkTimestamp(message, configRecord)
  }

  this.checkTimestamp = (message, configRecord) => {
    let messageTimestamp = new Date(message.timestamp)
    let oldestTimestamp = new Date('2017-10-07T00:00:00Z')
    let currentTimestamp = new Date(this.now() + configRecord.time_offset)
    if (messageTimestamp < oldestTimestamp || messageTimestamp > currentTimestamp) {
      throw new MessageRejected('timestamp-out-of-range', 'Message timestamp too old or in the future')
    }
  }

  // Used in V4 Docked
  this.checkMessageDock = async (message, header) => {
    if (
      message.StarSystem &&
      message.MarketID &&
      message.timestamp &&
      message.StarPos &&
      message.event &&
      message.DistFromStarLS &&
      message.StationEconomy &&
      message.StationEconomies &&
      message.StationFaction &&
      typeof message.StationFaction !== 'string' &&
      !(message.StationFaction instanceof String) &&
      message.StationGovernment &&
      message.StationName &&
      message.StationServices &&
      message.StationType
    ) {
      if (message.StationType === 'FleetCarrier') {
        throw new MessageRejected('fleet-carrier', 'Message from Fleet Carrier')
      }
      if (message.StationType === 'MegaShip') {
        throw new MessageRejected('megaship', 'Message from Mega Ship')
      }
      if (
        nonBGSFactions.find((factionName) => {
          return factionName.toLowerCase() === message.StationFaction.Name.toLowerCase()
        })
      ) {
        throw new MessageRejected('non-bgs-faction-station', 'Station owned by Non BGS Faction')
      }
      if (!message.StationFaction.FactionState) {
        message.StationFaction.FactionState = 'None'
      }
      if (!message.StationAllegiance) {
        message.StationAllegiance = 'Independent'
      }
      await this.checkSoftwareAndTimestamp(message, header)
    } else {
      throw new MessageRejected('invalid-message', 'Message is not valid')
    }
  }

  // Used in V4
  this.checkSystemWHistory = (message, history, factionArray, conflictsArray) => {
    for (let item of history) {
      if (
        item.government === message.SystemGovernment.toLowerCase() &&
        item.allegiance === message.SystemAllegiance.toLowerCase() &&
        item.state === message.SystemFaction.FactionState.toLowerCase() &&
        item.security === message.SystemSecurity.toLowerCase() &&
        item.population === message.Population &&
        item.controlling_minor_faction === message.SystemFaction.Name.toLowerCase() &&
        item.conflicts &&
        _.isEqual(
          _.sortBy(item.conflicts, ['faction1.name_lower']),
          _.sortBy(conflictsArray, ['faction1.name_lower']),
        ) &&
        _.isEqual(_.sortBy(item.factions, ['name_lower']), _.sortBy(factionArray, ['name_lower']))
      ) {
        return false
      }
    }
    return true
  }

  // Used in doFactionUpdate
  this.checkFactionWHistory = (
    message,
    messageFaction,
    history,
    activeStates,
    pendingStates,
    recoveringStates,
    conflicts,
  ) => {
    for (let item of history) {
      if (
        item.system_lower === message.StarSystem.toLowerCase() &&
        item.state === messageFaction.FactionState.toLowerCase() &&
        item.influence === messageFaction.Influence &&
        item.happiness === messageFaction.Happiness.toLowerCase() &&
        item.conflicts &&
        _.isEqual(_.sortBy(item.conflicts, ['opponent_name_lower']), _.sortBy(conflicts, ['opponent_name_lower'])) &&
        _.isEqual(_.sortBy(item.active_states, ['state']), _.sortBy(activeStates, ['state'])) &&
        _.isEqual(_.sortBy(item.pending_states, ['state']), _.sortBy(pendingStates, ['state'])) &&
        _.isEqual(_.sortBy(item.recovering_states, ['state']), _.sortBy(recoveringStates, ['state']))
      ) {
        return false
      }
    }
    return true
  }

  // Used in V4
  this.checkStationWHistory = (message, history, serviceArray) => {
    for (let item of history) {
      if (
        item.government === message.StationGovernment.toLowerCase() &&
        item.allegiance === message.StationAllegiance.toLowerCase() &&
        item.state === message.StationFaction.FactionState.toLowerCase() &&
        item.controlling_minor_faction === message.StationFaction.Name.toLowerCase() &&
        item.type === message.StationType.toLowerCase() &&
        _.isEqual(_.sortBy(item.services, ['name_lower']), _.sortBy(serviceArray, ['name_lower']))
      ) {
        return false
      }
    }
    return true
  }

  // Used in V4
  this.doFactionUpdate = async (messageFaction, dbFaction, message, factions, stations, system) => {
    // Set the happiness value to "none" if there is no happiness field or if the happiness string is empty
    let happiness
    if (!messageFaction.Happiness || messageFaction.Happiness.length === 0) {
      happiness = 'none'
    } else {
      happiness = messageFaction.Happiness.toLowerCase()
    }
    // Form the states arrays
    let activeStates = []
    if (messageFaction.ActiveStates) {
      activeStates = messageFaction.ActiveStates.map((activeState) => {
        return {
          state: activeState.State.toLowerCase(),
        }
      })
    }
    let pendingStates = []
    if (messageFaction.PendingStates) {
      pendingStates = messageFaction.PendingStates.map((pendingState) => {
        return {
          state: pendingState.State.toLowerCase(),
          trend: pendingState.Trend,
        }
      })
    }
    let recoveringStates = []
    if (messageFaction.RecoveringStates) {
      recoveringStates = messageFaction.RecoveringStates.map((recoveringState) => {
        return {
          state: recoveringState.State.toLowerCase(),
          trend: recoveringState.Trend,
        }
      })
    }
    let factionName = dbFaction.name_lower
    let lastHistoryRecord = {}
    // Form the conflicts array
    let conflicts = []
    if (message.Conflicts) {
      // First filter out the conflicts in this system that doesn't have this faction as a participant
      conflicts = message.Conflicts.filter((conflict) => {
        return (
          conflict.Faction1.Name.toLowerCase() === factionName || conflict.Faction2.Name.toLowerCase() === factionName
        )
      }).map((conflict) => {
        let opponent
        let stake
        let daysWon
        if (conflict.Faction1.Name.toLowerCase() === factionName) {
          opponent = conflict.Faction2.Name
          stake = conflict.Faction1.Stake
          daysWon = +conflict.Faction1.WonDays
        } else {
          opponent = conflict.Faction1.Name
          stake = conflict.Faction2.Stake
          daysWon = +conflict.Faction2.WonDays
        }
        let opponentId = factions.find((faction) => faction.name_lower === opponent.toLowerCase())._id
        let station = stations.find((station) => station.name_lower === stake.toLowerCase())
        let stationId = null
        // An explicit check is needed since the station at stake might not be in the database
        // This could be because nobody has sent sent data yet or it is a non dockable base
        if (station) {
          stationId = station._id
        }
        return {
          type: conflict.WarType,
          status: conflict.Status,
          opponent_name: opponent,
          opponent_name_lower: opponent.toLowerCase(),
          opponent_faction_id: opponentId,
          station_id: stationId,
          stake: stake,
          stake_lower: stake.toLowerCase(),
          days_won: daysWon,
        }
      })
    }

    // Check if the incoming message has any different faction detail
    let doUpdate = true
    let doUpdateTime = true
    // If the faction record itself has a newer time (and it exists - so not a basic record)
    // that means this record was updates by a newer message from some other system
    // So make sure not to update the main record time
    if (dbFaction.updated_at && dbFaction.updated_at > new Date(message.timestamp)) {
      doUpdateTime = false
    }

    // Get the faction presence element that needs to be updated
    let factionPresenceElement = dbFaction.faction_presence.find((presence) => {
      return presence.system_name_lower === message.StarSystem.toLowerCase()
    })

    if (
      factionPresenceElement &&
      factionPresenceElement.state === messageFaction.FactionState.toLowerCase() &&
      factionPresenceElement.influence === messageFaction.Influence &&
      factionPresenceElement.happiness === messageFaction.Happiness.toLowerCase() &&
      factionPresenceElement.conflicts &&
      _.isEqual(
        _.sortBy(factionPresenceElement.conflicts, ['opponent_name_lower']),
        _.sortBy(conflicts, ['opponent_name_lower']),
      ) &&
      _.isEqual(_.sortBy(factionPresenceElement.active_states, ['state']), _.sortBy(activeStates, ['state'])) &&
      _.isEqual(_.sortBy(factionPresenceElement.pending_states, ['state']), _.sortBy(pendingStates, ['state'])) &&
      _.isEqual(_.sortBy(factionPresenceElement.recovering_states, ['state']), _.sortBy(recoveringStates, ['state']))
    ) {
      // The presence data in the master record is the same as the incoming message so dont update
      doUpdate = false
    } else {
      let timeNow = this.now()
      let factionHistory = await ebgsHistoryFactionV5Model
        .find({
          faction_id: dbFaction._id,
          system_id: system._id,
          updated_at: {
            $lte: new Date(timeNow),
            $gte: new Date(timeNow - 172800000), // Get the faction history for the last 48 hours
          },
        })
        .sort({ updated_at: -1 })
        .lean()
      lastHistoryRecord = factionHistory.length > 0 ? factionHistory[0] : {}
      // Check if the incoming details is the same as any record present in the last 2 days
      // This prevents caching issues
      if (
        !this.checkFactionWHistory(
          message,
          messageFaction,
          factionHistory,
          activeStates,
          pendingStates,
          recoveringStates,
          conflicts,
        )
      ) {
        doUpdate = false
        doUpdateTime = false
      }
    }

    // doUpdate indicate if the new record should be added into the history and the master record data updated
    // doUpdateTime indicate if the master record's update time should be updated
    return {
      activeStates,
      pendingStates,
      recoveringStates,
      conflicts,
      happiness,
      doUpdate,
      doUpdateTime,
      lastHistoryRecord,
    }
  }

  // Used in V3 and V4
  this.correctCoordinates = (value) => {
    let floatValue = Number.parseFloat(value)
    let intValue = Math.round(floatValue * 32)
    return intValue / 32
  }

  // Used in V5
  this.setSystemRecord = async (systemAddress, systemObject) => {
    return await ebgsSystemsV5Model
      .findOneAndUpdate(
        {
          system_address: systemAddress,
        },
        systemObject,
        {
          upsert: true,
          runValidators: true,
          returnDocument: 'after',
        },
      )
      .lean()
  }

  // Used in V5
  this.setFactionRecord = async (nameLower, factionObject) => {
    return await ebgsFactionsV5Model
      .findOneAndUpdate(
        {
          name_lower: nameLower,
        },
        factionObject,
        {
          upsert: true,
          runValidators: true,
          returnDocument: 'after',
        },
      )
      .lean()
  }

  // Used in V5. A faction with its presence in this system in full, and only the names of its
  // other presence systems (for the history's systems list). Large factions are present in
  // thousands of systems, so reading every presence in full made each message cost megabytes.
  this.getFactionForSystem = async (nameLower, systemId) => {
    const [faction] = await ebgsFactionsV5Model.aggregate([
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

  // Used in V5. Replace this system's entry in a faction's presence list, or add it, and
  // set the faction's updated_at when given.
  this.setFactionPresence = async (nameLower, presence, exists, updatedAt) => {
    const update = exists ? { $set: { 'faction_presence.$[p]': presence } } : { $push: { faction_presence: presence } }
    if (updatedAt) {
      update.$set = { ...update.$set, updated_at: updatedAt }
    }
    return await ebgsFactionsV5Model.updateOne({ name_lower: nameLower }, update, {
      runValidators: true,
      arrayFilters: exists ? [{ 'p.system_id': presence.system_id }] : undefined,
    })
  }

  // Used in V5. The faction has left this system.
  this.removeFactionPresence = async (nameLower, systemNameLower, updatedAt) => {
    return await ebgsFactionsV5Model.updateOne(
      { name_lower: nameLower },
      { $pull: { faction_presence: { system_name_lower: systemNameLower } }, $set: { updated_at: updatedAt } },
      { runValidators: true },
    )
  }

  // Used in V5
  this.setStationRecord = async (marketId, stationObject) => {
    return await ebgsStationsV5Model
      .findOneAndUpdate(
        {
          market_id: marketId,
        },
        stationObject,
        {
          upsert: true,
          runValidators: true,
          returnDocument: 'after',
        },
      )
      .lean()
  }

  // Used in V4
  this.setSystemHistory = async (historyObject) => {
    let document = new ebgsHistorySystemV5Model(historyObject)
    await document.save()
  }

  // Used in V4
  this.setFactionHistory = async (historyObject) => {
    let document = new ebgsHistoryFactionV5Model(historyObject)
    await document.save()
  }

  // Used in V4
  this.setStationHistory = async (historyObject) => {
    let document = new ebgsHistoryStationV5Model(historyObject)
    await document.save()
  }
}
