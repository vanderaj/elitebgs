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
// column and field labels from here, and each label's help button shows the description, with
// a link to the Guide's explanation of the term where there is more to say (glossary.ts).

import {
  mdiAccountGroupOutline,
  mdiBankOutline,
  mdiChessQueen,
  mdiClockOutline,
  mdiCrownOutline,
  mdiEarth,
  mdiFactory,
  mdiFlagOutline,
  mdiMapMarkerDistance,
  mdiPulse,
  mdiShieldOutline,
  mdiSpaceStation,
  mdiStarFourPointsOutline,
  mdiStorefrontOutline,
} from '@mdi/js'
import type { GlossaryId } from './glossary'

export interface Field {
  label: string
  description: string
  /** The Guide's entry for the term, for the help's "more" link */
  guide?: GlossaryId
}

function field(label: string, description: string, more: { guide?: GlossaryId } = {}): Field {
  return { label, description, ...more }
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
    { guide: 'security' },
  ),
  population: field('Population', 'How many people live in the system.'),
  state: field('State', "The controlling faction's main state in the system.", { guide: 'states' }),
  controllingFaction: field('Controlling faction', 'The faction that controls the system.', {
    guide: 'controlling-faction',
  }),
  stationOwner: field(
    'Station owner',
    'The faction that controls the station or settlement. A faction can only go into conflict over the assets it owns.',
    { guide: 'controlling-faction' },
  ),
  powerplay: field(
    'PowerPlay',
    'The power that controls the system and how firmly (Exploited, Fortified or Stronghold), or Unoccupied for a system powers can acquire. Changes weekly.',
    { guide: 'powerplay' },
  ),
  controlling: field('Controlling', 'Whether this faction controls the system.', { guide: 'controlling-faction' }),
  influence: field(
    'Influence',
    "The faction's share of influence in the system. All factions in a system add up to 100%. Warnings mark a faction close to Expansion (over 75%), a coup (over 60% without control) or Retreat (under 2.5%), and, among a system's factions, two within 2 points of each other, at least one of them owning a station there, which can go into conflict.",
    { guide: 'influence' },
  ),
  factionState: field('State', "The faction's main state in the system.", { guide: 'states' }),
  happiness: field('Happiness', 'How happy the population is with the faction.', { guide: 'happiness' }),
  activeStates: field('Active states', 'States in effect now.', { guide: 'states' }),
  pendingStates: field('Pending states', 'States that may begin at a coming tick, with their trend.', {
    guide: 'states',
  }),
  recoveringStates: field('Recovering states', 'States that have ended and are wearing off, with their trend.', {
    guide: 'states',
  }),
  tickChange: field(
    'Change at last tick',
    'How much the influence changed at the most recent tick, in percentage points: the latest value against the last one received before the tick.',
    { guide: 'tick' },
  ),
  updated: field('Last updated', 'When Elite BGS last received data for this from a player.', { guide: 'updates' }),
  systemsPresent: field('Systems present', 'How many systems the faction is present in.'),
  systemsControlled: field('Systems controlled', 'How many systems the faction controls.'),
  stationType: field('Type', 'The kind of station. Not known yet for a settlement only seen on approach.', {
    guide: 'stations',
  }),
  distance: field('Distance from star', 'How far the station is from the arrival star, in light seconds.', {
    guide: 'stations',
  }),
  services: field('Services', 'What the station offers.'),
  conflictType: field('Type', 'War, civil war or election.', { guide: 'conflicts' }),
  conflictStatus: field('Status', 'Pending, active or ended.', { guide: 'conflicts' }),
  opponent: field('Opponent', 'The faction on the other side.', { guide: 'conflicts' }),
  stake: field(
    'At stake',
    'The station, settlement or installation this faction owns and would lose to the other if it loses the conflict. A faction with nothing at stake risks only influence.',
    { guide: 'conflicts' },
  ),
  stakeKind: field(
    'Kind',
    'What the asset at stake is: a station or port type, a settlement, or an installation. Not seen yet when nobody has reported it to Elite BGS.',
    { guide: 'conflicts' },
  ),
  installation: field('Installation', 'An orbital asset you can’t dock at, which factions fight over like stations.', {
    guide: 'installations',
  }),
  installationKind: field(
    'Identified',
    'Whether a signal scan has confirmed it is an installation. One only named as a conflict’s stake could also be a station nobody has visited yet.',
    { guide: 'installations' },
  ),
  owner: field(
    'Owner',
    'The faction that owns it, as the latest conflict over it showed. Unknown until a conflict names it: signal scans don’t say.',
    { guide: 'installations' },
  ),
  lastSeen: field('Last seen', 'When a player’s scan or a conflict last reported it.', { guide: 'installations' }),
  daysWon: field(
    'Days won',
    'Days won so far. The first faction to win four days wins; otherwise the one with more days after seven, and an equal count is a draw.',
    {
      guide: 'conflicts',
    },
  ),
  targetDistance: field('Distance (ly)', 'How far the system is from the expanding system, in light years.', {
    guide: 'expansion',
  }),
  factionCount: field(
    'Factions',
    'How many factions are in the system. A system with 7 is full, and expanding into it is an invasion.',
    { guide: 'expansion' },
  ),
  targetNotes: field(
    'Notes',
    'Whether expanding there would be an invasion, and whether the faction retreated from it before.',
    { guide: 'expansion' },
  ),
  controlType: field(
    'Control',
    'How firmly the power holds the system: Exploited, Fortified or Stronghold. Exploited systems are the easiest to lose.',
    { guide: 'powerplay' },
  ),
  supportingSystem: field(
    'Supporting system',
    "The nearest of the power's Fortified (within 20 ly) or Stronghold (within 30 ly) systems, which lets it acquire this one.",
    { guide: 'powerplay' },
  ),
  acquisitionProgress: field(
    'Progress',
    "The power's progress towards acquiring the system this week. At 30% it starts a conflict for it; at 100% it acquires it.",
    { guide: 'powerplay' },
  ),
  contested: field('Contested', 'Whether two or more powers have reached 30% there, and are competing for it.', {
    guide: 'powerplay',
  }),
  reinforcement: field('Reinforcement', 'Control points the power has earned there this week.', {
    guide: 'powerplay',
  }),
  undermining: field('Undermining', 'Control points other powers have taken from it there this week.', {
    guide: 'powerplay',
  }),
  powerplayUpdated: field(
    'PowerPlay reported',
    'When the system’s PowerPlay values were last received. Values from before this week’s cycle began (Thursday 07:00 UTC) may have changed.',
    { guide: 'powerplay' },
  ),
  commodity: field('Commodity', 'A trade good bought and sold on station markets.', { guide: 'markets' }),
  marketGroup: field('Group', 'The markets that share this value of what the comparison is grouped by.', {
    guide: 'markets',
  }),
  marketCount: field(
    'Markets',
    'Markets that match the filters and were reported in the period, whether they trade the commodity or not.',
    { guide: 'markets' },
  ),
  trading: field('Trading', 'Of those, the markets that buy the commodity (to sell it) or sell it (to buy it).', {
    guide: 'markets',
  }),
  priceLowest: field('Lowest', 'The lowest price among the markets trading it, in credits a tonne.', {
    guide: 'markets',
  }),
  priceLowerQuartile: field('Lower quartile', 'A quarter of the markets trading it are at or below this price.', {
    guide: 'markets',
  }),
  priceMedian: field('Median', 'Half the markets trading it are at or below this price, half at or above.', {
    guide: 'markets',
  }),
  priceUpperQuartile: field('Upper quartile', 'Three quarters of the markets trading it are at or below this price.', {
    guide: 'markets',
  }),
  priceHighest: field('Highest', 'The highest price among the markets trading it, in credits a tonne.', {
    guide: 'markets',
  }),
  quantityMedian: field(
    'Median quantity',
    'Half the markets trading it want (or hold) more tonnes than this, half fewer.',
    { guide: 'markets' },
  ),
  price: field(
    'Price',
    'Credits a tonne: what the station pays when you sell, or asks when you buy, when the market was last reported.',
    { guide: 'markets' },
  ),
  quantity: field('Quantity', 'Tonnes the station will buy, or has for sale.', { guide: 'markets' }),
  commodityCategory: field('Category', 'The commodity’s category in the game’s market.'),
  buyPrice: field('Buy price', 'Credits a tonne the station asks when you buy from it.', { guide: 'markets' }),
  stock: field('Stock', 'Tonnes the station has for sale.', { guide: 'markets' }),
  sellPrice: field('Sell price', 'Credits a tonne the station pays when you sell to it.', { guide: 'markets' }),
  demand: field('Demand', 'Tonnes the station will buy.', { guide: 'markets' }),
  galacticAverage: field(
    'Galactic average',
    'The average price the game’s market lists for the commodity across the galaxy, when the report gave it.',
    { guide: 'markets' },
  ),
  ownerStates: field(
    'Owner states',
    'The station owner’s active states when the station was reported. Boom and Expansion usually raise market prices.',
    { guide: 'states' },
  ),
  origin: field('Origin', 'Colonised: built by commanders through colonisation. Original: every other station.', {
    guide: 'markets',
  }),
  distanceLy: field('Distance (ly)', 'How far the station’s system is from the system you searched near.'),
  marketReported: field(
    'Reported',
    'When a commander last sent this market to EDDN. Markets nobody reports for 30 days are removed.',
    { guide: 'markets' },
  ),
  stockGroup: field('Group', 'The stations that share this value of what the comparison is grouped by.', {
    guide: 'outfitting',
  }),
  stationsReported: field(
    'Stations',
    'Stations that match the filters and reported their outfitting (or shipyard) in the period, whether they sell what you chose or not.',
    { guide: 'outfitting' },
  ),
  selling: field('Selling', 'Of those, the stations that sell everything you chose.', { guide: 'outfitting' }),
  sellingShare: field('Share', 'The part of the group’s stations that sell everything you chose.', {
    guide: 'outfitting',
  }),
  stockReported: field(
    'Reported',
    'When a commander last sent this station’s outfitting or shipyard to EDDN. Reports nobody renews for 30 days are removed.',
    { guide: 'outfitting' },
  ),
  illegalHere: field(
    'Illegal here',
    'Commodities illegal at the station, as its last market report said. Its black market buys these, and stolen goods of any kind. Not every report says.',
    { guide: 'black-markets' },
  ),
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

// The icon on a field's summary card at the top of a detail page (DetailList). Decorative: the
// label says what the field is.
const ICONS: Partial<Record<keyof typeof FIELDS, string>> = {
  system: mdiStarFourPointsOutline,
  government: mdiBankOutline,
  allegiance: mdiFlagOutline,
  primaryEconomy: mdiFactory,
  secondaryEconomy: mdiFactory,
  economy: mdiStorefrontOutline,
  security: mdiShieldOutline,
  population: mdiAccountGroupOutline,
  state: mdiPulse,
  controllingFaction: mdiCrownOutline,
  stationOwner: mdiCrownOutline,
  powerplay: mdiChessQueen,
  systemsPresent: mdiEarth,
  systemsControlled: mdiCrownOutline,
  stationType: mdiSpaceStation,
  distance: mdiMapMarkerDistance,
  updated: mdiClockOutline,
}

const ICON_OF = new Map<Field, string>(
  Object.entries(ICONS).map(([key, icon]) => [FIELDS[key as keyof typeof FIELDS], icon]),
)

export function fieldIcon(field: Field): string | undefined {
  return ICON_OF.get(field)
}
