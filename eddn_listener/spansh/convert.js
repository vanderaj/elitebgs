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

// Turns one record of a Spansh galaxy dump (https://spansh.co.uk/dumps) into the journal
// messages the listener already understands, so imported data is stored exactly as EDDN
// data is. Spansh uses display names ("Civil War", "Low Criminal"); the tables below map
// them to what the game writes in the journal. Anything not in a table is reported by the
// caller instead of guessed.

const nonBGSFactions = require('../nonBGSFactions')

const SOFTWARE = { softwareName: 'Spansh import', softwareVersion: '1.0.0', gameversion: '4.0.0' }

const ALLEGIANCE = {
  Alliance: 'Alliance',
  Empire: 'Empire',
  Federation: 'Federation',
  Independent: 'Independent',
  'Pilots Federation': 'PilotsFederation',
  Thargoid: 'Thargoid',
  Guardian: 'Guardian',
  None: 'None',
}

// Plain government words, as factions carry them; systems and stations use $government_x;
const GOVERNMENT = {
  Anarchy: 'Anarchy',
  Communism: 'Communism',
  Confederacy: 'Confederacy',
  Cooperative: 'Cooperative',
  Corporate: 'Corporate',
  Democracy: 'Democracy',
  Dictatorship: 'Dictatorship',
  Feudal: 'Feudal',
  Patronage: 'Patronage',
  'Prison Colony': 'PrisonColony',
  Theocracy: 'Theocracy',
  Engineer: 'Engineer',
  None: 'None',
}

const ECONOMY = {
  Agriculture: 'Agri',
  Colony: 'Colony',
  Extraction: 'Extraction',
  'High Tech': 'HighTech',
  Industrial: 'Industrial',
  Military: 'Military',
  None: 'None',
  Refinery: 'Refinery',
  Service: 'Service',
  Terraforming: 'Terraforming',
  Tourism: 'Tourism',
  Repair: 'Repair',
  Rescue: 'Rescue',
  Damaged: 'Damaged',
  Prison: 'Prison',
}

const SECURITY = {
  High: '$system_security_high;',
  Medium: '$system_security_medium;',
  Low: '$system_security_low;',
  Anarchy: '$galaxy_map_info_state_anarchy;',
  Lawless: '$galaxy_map_info_state_lawless;',
  'High Criminal': '$galaxy_map_security_high_criminal;',
  'Medium Criminal': '$galaxy_map_security_medium_criminal;',
  'Low Criminal': '$galaxy_map_security_low_criminal;',
}

const STATE = {
  None: 'None',
  Blight: 'Blight',
  Boom: 'Boom',
  Bust: 'Bust',
  'Civil Liberty': 'CivilLiberty',
  'Civil Unrest': 'CivilUnrest',
  'Civil War': 'CivilWar',
  Drought: 'Drought',
  Election: 'Election',
  Expansion: 'Expansion',
  Famine: 'Famine',
  'Infrastructure Failure': 'InfrastructureFailure',
  Investment: 'Investment',
  Lockdown: 'Lockdown',
  'Natural Disaster': 'NaturalDisaster',
  Outbreak: 'Outbreak',
  'Pirate Attack': 'PirateAttack',
  'Public Holiday': 'PublicHoliday',
  Retreat: 'Retreat',
  'Terrorist Attack': 'Terrorism',
  War: 'War',
}

// Station types the BGS tracks; null means skip (carriers, megaships, colonisation depots)
const STATION_TYPE = {
  'Coriolis Starport': 'Coriolis',
  'Orbis Starport': 'Orbis',
  'Ocellus Starport': 'Ocellus',
  'Dodec Starport': 'Dodec',
  Outpost: 'Outpost',
  'Asteroid base': 'AsteroidBase',
  'Planetary Outpost': 'CraterOutpost',
  'Planetary Port': 'CraterPort',
  'Dockable Planet Station': 'SurfaceStation',
  Settlement: 'OnFootSettlement',
  'Surface Settlement': 'OnFootSettlement',
  'Drake-Class Carrier': null,
  'Mega ship': null,
  'Space Construction Depot': null,
  'Planetary Construction Depot': null,
}

const SERVICE = {
  Dock: 'dock',
  Autodock: 'autodock',
  Market: 'commodities',
  Contacts: 'contacts',
  'Universal Cartographics': 'exploration',
  Missions: 'missions',
  'Missions Generated': 'missionsgenerated',
  Outfitting: 'outfitting',
  'Crew Lounge': 'crewlounge',
  Restock: 'rearm',
  Refuel: 'refuel',
  Repair: 'repair',
  Shipyard: 'shipyard',
  Tuning: 'tuning',
  Workshop: 'engineer',
  'Flight Controller': 'flightcontroller',
  'Station Operations': 'stationoperations',
  'Station Menu': 'stationMenu',
  Powerplay: 'powerplay',
  'Search and Rescue': 'searchrescue',
  'Technology Broker': 'techBroker',
  'Material Trader': 'materialtrader',
  Shop: 'shop',
  Livery: 'livery',
  'Social Space': 'socialspace',
  Bartender: 'bartender',
  'Black Market': 'blackmarket',
  // Law & Disorder (4.5) replaced Interstellar Factors with the Record Cleaner
  'Interstellar Factors Contact': 'UnderworldContact',
  'Vista Genomics': 'vistagenomics',
  'Pioneer Supplies': 'pioneersupplies',
  'Apex Interstellar': 'apexinterstellar',
  'Frontline Solutions': 'frontlinesolutions',
  'Redemption Office': 'voucherredemption',
  'Refinery Contact': 'refinery',
  // Starports' colonisation contact; depots (skipped) offer Construction Services.
  // Checked against EDDN for Kojima Enterprise (market 4409135619).
  'System Colonisation': 'registeringcolonisation',
  'Construction Services': 'colonisationcontribution',
  'On Dock Mission': 'ondockmission',
  'Squadron Bank': 'squadronBank',
  'Record Cleaner': 'UnderworldContact',
  // Carrier services sometimes listed on stations: not BGS data
  'Fleet Carrier Administration': null,
  'Fleet Carrier Fuel': null,
  'Fleet Carrier Management': null,
  'Fleet Carrier Vendor': null,
}

/**
 * Look a display name up in a table. Unknown names are counted in `unknown` under
 * `field` and returned as undefined.
 */
function lookup(table, field, value, unknown) {
  if (value === undefined || value === null) return undefined
  if (Object.hasOwn(table, value)) return table[value]
  unknown[`${field}: ${value}`] = (unknown[`${field}: ${value}`] ?? 0) + 1
  return undefined
}

const states = (list, field, unknown, withTrend) =>
  (list ?? [])
    .map((s) => {
      const state = lookup(STATE, field, s.state, unknown)
      if (!state) return null
      return withTrend ? { State: state, Trend: s.trend ?? 0 } : { State: state }
    })
    .filter(Boolean)

/**
 * The FSDJump-like message for a system, or null with a reason.
 * Returns { message, header } or { skip: reason }.
 */
function toJumpMessage(record, unknown = {}) {
  const controlling = record.controllingFaction
  const factions = (record.factions ?? []).filter((f) => !nonBGSFactions.includes(f.name))
  if (!controlling || factions.length === 0) return { skip: 'no-factions' }
  // Prison megaship systems: a detention company "controls" them and there is no BGS
  if (record.government === 'Prison') return { skip: 'prison megaship' }
  // The faction data's own time when Spansh has it: the record date can be newer (a body scan)
  const timestamp = record.timestamps?.factions ?? record.date
  if (!timestamp) return { skip: 'no-timestamp' }

  const government = lookup(GOVERNMENT, 'system government', record.government, unknown)
  const economy = lookup(ECONOMY, 'economy', record.primaryEconomy, unknown)
  const secondEconomy = lookup(ECONOMY, 'economy', record.secondaryEconomy ?? 'None', unknown)
  const security = lookup(SECURITY, 'security', record.security, unknown)
  const allegiance = lookup(ALLEGIANCE, 'allegiance', record.allegiance, unknown)
  if (!government || !economy || !security || !allegiance) return { skip: 'unknown-system-value' }

  const messageFactions = []
  for (const f of factions) {
    const factionGovernment = lookup(GOVERNMENT, 'faction government', f.government, unknown)
    const factionAllegiance = lookup(ALLEGIANCE, 'allegiance', f.allegiance, unknown)
    const state = lookup(STATE, 'faction state', f.state ?? 'None', unknown)
    if (!factionGovernment || !factionAllegiance || !state) return { skip: 'unknown-faction-value' }
    // Spansh lists the controlling faction's states only on controllingFaction
    const source = f.name === controlling.name ? { ...f, ...controlling, influence: f.influence } : f
    messageFactions.push({
      Name: f.name,
      FactionState: state,
      Government: factionGovernment,
      Allegiance: factionAllegiance,
      Influence: f.influence,
      Happiness: '', // not in Spansh dumps: stored as "none"
      ActiveStates: states(source.activeStates, 'active state', unknown, false),
      PendingStates: states(source.pendingStates, 'pending state', unknown, true),
      RecoveringStates: states(source.recoveringStates, 'recovering state', unknown, true),
    })
  }
  if (!messageFactions.some((f) => f.Name === controlling.name)) return { skip: 'controlling-faction-missing' }

  return {
    header: SOFTWARE,
    message: {
      event: 'FSDJump',
      timestamp,
      StarSystem: record.name,
      SystemAddress: record.id64,
      StarPos: [record.coords.x, record.coords.y, record.coords.z],
      SystemAllegiance: allegiance,
      SystemEconomy: `$economy_${economy};`,
      SystemSecondEconomy: `$economy_${secondEconomy};`,
      SystemGovernment: `$government_${government};`,
      SystemSecurity: security,
      Population: record.population ?? 0,
      SystemFaction: {
        Name: controlling.name,
        FactionState: messageFactions.find((f) => f.Name === controlling.name).FactionState,
      },
      Factions: messageFactions,
      Conflicts: [], // not in Spansh dumps
    },
  }
}

/**
 * Every station of a system record (orbital ones and those on bodies). A station on a
 * body without its own distance gets the body's distance from the arrival star.
 */
function stationsOf(record) {
  const stations = [...(record.stations ?? [])]
  for (const body of record.bodies ?? []) {
    for (const station of body.stations ?? []) {
      stations.push({ distanceToArrival: body.distanceToArrival, ...station })
    }
  }
  return stations
}

/**
 * Docked-like messages for a system's stations. Returns { messages, skipped } where
 * skipped counts stations left out, by reason.
 */
function toDockMessages(record, unknown = {}) {
  const messages = []
  const skipped = {}
  const skip = (reason) => (skipped[reason] = (skipped[reason] ?? 0) + 1)
  const factionAllegiance = new Map((record.factions ?? []).map((f) => [f.name, f.allegiance]))

  for (const s of stationsOf(record)) {
    if (!s.type) {
      skip('no-type')
      continue
    }
    const type = lookup(STATION_TYPE, 'station type', s.type, unknown)
    if (type === null) {
      skip(`type ${s.type}`)
      continue
    }
    if (!type) {
      skip('unknown-type')
      continue
    }
    // The listener needs a distance; 0 would read as missing
    // Colonisation builds, not yet part of the BGS
    if (s.government === 'Megaconstruction') {
      skip('under construction')
      continue
    }
    if (!s.controllingFaction || !s.updateTime || !s.government || !s.primaryEconomy || !s.distanceToArrival) {
      skip('incomplete')
      continue
    }
    const government = lookup(GOVERNMENT, 'station government', s.government, unknown)
    const economy = lookup(ECONOMY, 'economy', s.primaryEconomy, unknown)
    const state = lookup(STATE, 'station state', s.controllingFactionState ?? 'None', unknown)
    // Station allegiance is often missing in the dump; the owner's allegiance is the same thing
    const allegiance = lookup(
      ALLEGIANCE,
      'allegiance',
      s.allegiance ?? factionAllegiance.get(s.controllingFaction) ?? 'Independent',
      unknown,
    )
    if (!government || !economy || !state || !allegiance) {
      skip('unknown-value')
      continue
    }
    const economies = Object.entries(s.economies ?? {})
      .map(([name, share]) => {
        const e = lookup(ECONOMY, 'economy', name, unknown)
        // Spansh gives proportions as percentages; the journal uses fractions
        return e ? { Name: `$economy_${e};`, Proportion: share / 100 } : null
      })
      .filter(Boolean)
    const services = [
      ...new Set((s.services ?? []).map((name) => lookup(SERVICE, 'service', name, unknown)).filter(Boolean)),
    ]

    messages.push({
      header: SOFTWARE,
      message: {
        event: 'Docked',
        timestamp: s.updateTime,
        StarSystem: record.name,
        SystemAddress: record.id64,
        StarPos: [record.coords.x, record.coords.y, record.coords.z],
        MarketID: s.id,
        StationName: s.name,
        StationType: type,
        DistFromStarLS: s.distanceToArrival,
        StationFaction: { Name: s.controllingFaction, FactionState: state },
        StationGovernment: `$government_${government};`,
        StationAllegiance: allegiance,
        StationEconomy: `$economy_${economy};`,
        StationEconomies: economies,
        StationServices: services,
      },
    })
  }
  return { messages, skipped }
}

/** Parse one line of a Spansh dump (a JSON array written one record per line). */
function parseLine(line) {
  const text = line.trim().replace(/,$/, '')
  if (text === '' || text === '[' || text === ']') return null
  return JSON.parse(text)
}

module.exports = { toJumpMessage, toDockMessages, stationsOf, parseLine }
