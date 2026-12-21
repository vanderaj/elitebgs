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

// Every field the BGS pages show, with its label and a short description. Pages take their
// column and field labels from here, so the in-site help (a later stage) has one place to grow
// from.

export interface Field {
  label: string
  description: string
}

function field(label: string, description: string): Field {
  return { label, description }
}

export const FIELDS = {
  system: field('System', 'A star system.'),
  faction: field('Faction', 'A minor faction, which competes for influence in the systems it is present in.'),
  station: field('Station', 'A starport, outpost, planetary port or settlement.'),
  government: field(
    'Government',
    'How the controlling faction governs. Criminal is the game’s name for Anarchy since Law & Disorder.',
  ),
  allegiance: field('Allegiance', 'The superpower the faction or system is aligned with, or Independent.'),
  primaryEconomy: field('Primary economy', 'The main economy of the system.'),
  secondaryEconomy: field('Secondary economy', 'The second economy of the system, if any.'),
  economy: field('Economy', 'The main economy of the station.'),
  security: field(
    'Security',
    'The level of security in the system. Criminal means it is run by a Criminal (formerly Anarchy) faction.',
  ),
  population: field('Population', 'How many people live in the system.'),
  state: field('State', "The controlling faction's main state in the system."),
  controllingFaction: field('Controlling faction', 'The faction that controls the system or station.'),
  controlling: field('Controlling', 'Whether this faction controls the system.'),
  influence: field(
    'Influence',
    "The faction's share of influence in the system. All factions in a system add up to 100%.",
  ),
  factionState: field('State', "The faction's main state in the system."),
  happiness: field('Happiness', 'How happy the population is with the faction.'),
  activeStates: field('Active states', 'States in effect now.'),
  pendingStates: field('Pending states', 'States that may begin at a coming tick, with their trend.'),
  recoveringStates: field('Recovering states', 'States that have ended and are wearing off, with their trend.'),
  tickChange: field(
    'Change at last tick',
    'How much the influence changed at the most recent tick, in percentage points: the latest value against the last one received before the tick.',
  ),
  updated: field('Last updated', 'When Elite BGS last received data for this from a player.'),
  systemsPresent: field('Systems present', 'How many systems the faction is present in.'),
  systemsControlled: field('Systems controlled', 'How many systems the faction controls.'),
  stationType: field('Type', 'The kind of station.'),
  distance: field('Distance from star', 'How far the station is from the arrival star, in light seconds.'),
  services: field('Services', 'What the station offers.'),
  conflictType: field('Type', 'War, civil war or election.'),
  conflictStatus: field('Status', 'Pending, active or ended.'),
  opponent: field('Opponent', 'The faction on the other side.'),
  stake: field('At stake', 'The station or settlement the winner gains from the loser.'),
  daysWon: field('Days won', 'Days won so far. The first faction to win four days wins the conflict.'),
  username: field('User name', 'The Discord user name, updated each time the user logs in.'),
  discordId: field('Discord ID', "The user's Discord account number, which never changes."),
  access: field('Access', 'Normal, administrator, or banned (can no longer change what it monitors).'),
  monitoredFactions: field('Monitored factions', 'Factions shown on the home page.'),
  monitoredSystems: field('Monitored systems', 'Systems shown on the home page.'),
} as const satisfies Record<string, Field>

export const ACCESS_NAMES = { NORMAL: 'Normal', ADMIN: 'Administrator', BANNED: 'Banned' } as const

// Station services as the game names them. Keys are the journal's StationServices values.
const SERVICE_NAMES: Record<string, string> = {
  apexinterstellar: 'Apex Interstellar',
  autodock: 'Autodock',
  bartender: 'Bartender',
  blackmarket: 'Black Market',
  carriervendor: 'Carrier Vendor',
  colonisationcontribution: 'Colonisation Contribution',
  commodities: 'Commodity Market',
  contacts: 'Contacts',
  crewlounge: 'Crew Lounge',
  dock: 'Docking',
  engineer: 'Engineer',
  exploration: 'Universal Cartographics',
  facilitator: 'Interstellar Factors',
  flightcontroller: 'Flight Controller',
  frontlinesolutions: 'Frontline Solutions',
  livery: 'Livery',
  materialtrader: 'Material Trader',
  missions: 'Missions',
  missionsgenerated: 'Mission Board',
  modulepacks: 'Module Packs',
  ondockmission: 'On-Dock Missions',
  outfitting: 'Outfitting',
  pioneersupplies: 'Pioneer Supplies',
  powerplay: 'Power Contact',
  rearm: 'Restock',
  refinery: 'Refinery Contact',
  refuel: 'Refuel',
  registeringcolonisation: 'System Colonisation',
  repair: 'Repair',
  searchrescue: 'Search and Rescue',
  shipyard: 'Shipyard',
  shop: 'Shop',
  socialspace: 'Social Space',
  stationmenu: 'Station Menu',
  stationoperations: 'Station Operations',
  techbroker: 'Technology Broker',
  tuning: 'Workshop',
  underworldcontact: 'Record Cleaner',
  vistagenomics: 'Vista Genomics',
}

// "techBroker" -> "Tech Broker" for a service not in the table
export function serviceName(key: string): string {
  return (
    SERVICE_NAMES[key.toLowerCase()] ?? key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase())
  )
}
