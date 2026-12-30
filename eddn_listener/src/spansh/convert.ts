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

// Turns one record of a Spansh galaxy dump (https://spansh.co.uk/dumps) into the journal
// messages the listener already understands, so imported data is stored exactly as EDDN
// data is. Spansh uses display names ("Civil War", "Low Criminal"); the tables below map
// them to what the game writes in the journal. Anything not in a table is reported by the
// caller instead of guessed.

import type {
  ApproachSettlementInput,
  DockMessageInput,
  JumpMessageInput,
  MarketMessage,
  MessageHeader,
  OutfittingMessage,
  ShipyardMessage,
} from '../eddn/messages.ts'
import { nonBGSFactions, nonBGSStationOwners } from '../non-bgs-factions.ts'

// The parts of a dump record used here. The dump isn't validated against this: lookups
// tolerate missing values, and the messages built from it pass the journal's own checks.
export interface SpanshState {
  state: string
  trend?: number
}

export interface SpanshFaction {
  name: string
  allegiance?: string
  government?: string
  influence?: number
  state?: string
  activeStates?: SpanshState[]
  pendingStates?: SpanshState[]
  recoveringStates?: SpanshState[]
}

export interface SpanshStation {
  id: number
  name: string
  type?: string
  updateTime?: string
  government?: string
  allegiance?: string
  primaryEconomy?: string
  economies?: Record<string, number>
  services?: string[]
  controllingFaction?: string
  controllingFactionState?: string
  distanceToArrival?: number
  market?: SpanshMarket
  outfitting?: { updateTime?: string | null; modules?: { symbol: string }[] }
  shipyard?: { updateTime?: string | null; ships?: { symbol: string }[] }
  /** Set by stationsOf for a station listed under a body (a surface port or settlement) */
  onBody?: boolean
}

/** A station's market as Spansh has it: no mean prices, brackets or flags, and prohibited goods by name. */
export interface SpanshMarket {
  updateTime?: string | null
  commodities?: SpanshCommodity[]
  prohibitedCommodities?: string[]
}

export interface SpanshCommodity {
  symbol: string
  name?: string
  demand?: number
  supply?: number
  buyPrice?: number
  sellPrice?: number
}

export interface SpanshRecord {
  id64: number
  name: string
  coords: { x: number; y: number; z: number }
  date?: string
  timestamps?: { factions?: string; powerState?: string }
  allegiance?: string
  government?: string
  primaryEconomy?: string
  secondaryEconomy?: string
  security?: string
  population?: number
  controllingFaction?: SpanshFaction
  factions?: SpanshFaction[]
  stations?: SpanshStation[]
  bodies?: { distanceToArrival?: number; stations?: SpanshStation[] }[]
  controllingPower?: string
  powers?: string[]
  powerState?: string
  powerStateControlProgress?: number
  powerStateReinforcement?: number
  powerStateUndermining?: number
  powerConflictProgress?: { power: string; progress: number }[]
}

/** The PowerPlay fields of a jump message */
export type PowerplayMessageFields = Pick<
  JumpMessageInput,
  | 'ControllingPower'
  | 'Powers'
  | 'PowerplayState'
  | 'PowerplayStateControlProgress'
  | 'PowerplayStateReinforcement'
  | 'PowerplayStateUndermining'
  | 'PowerplayConflictProgress'
>

/** A record's PowerPlay values as a jump message has them (none for a system outside PowerPlay). */
export function powerplayFields(record: SpanshRecord): PowerplayMessageFields {
  const fields: PowerplayMessageFields = {}
  if (record.controllingPower) fields.ControllingPower = record.controllingPower
  if (record.powers?.length) fields.Powers = record.powers
  if (record.powerState) fields.PowerplayState = record.powerState
  if (record.powerStateControlProgress !== undefined)
    fields.PowerplayStateControlProgress = record.powerStateControlProgress
  if (record.powerStateReinforcement !== undefined) fields.PowerplayStateReinforcement = record.powerStateReinforcement
  if (record.powerStateUndermining !== undefined) fields.PowerplayStateUndermining = record.powerStateUndermining
  if (record.powerConflictProgress?.length) {
    fields.PowerplayConflictProgress = record.powerConflictProgress.map((p) => ({
      Power: p.power,
      ConflictProgress: p.progress,
    }))
  }
  return fields
}

/**
 * When a record's PowerPlay values were seen: their own time, or for a system outside
 * PowerPlay the faction data's time (a visit that would have reported PowerPlay if it had any).
 */
export function powerplayTime(record: SpanshRecord): string | undefined {
  return record.timestamps?.powerState ?? record.timestamps?.factions
}

/** Unmapped values seen, as "field: value" → count */
export type UnknownValues = Record<string, number>

export type JumpResult = { message: JumpMessageInput; header: MessageHeader } | { skip: string }

export interface DockResult {
  messages: { message: DockMessageInput | ApproachSettlementInput; header: MessageHeader }[]
  skipped: Record<string, number>
}

const SOFTWARE: MessageHeader = { softwareName: 'Spansh import', softwareVersion: '1.0.0', gameversion: '4.0.0' }

const ALLEGIANCE: Readonly<Record<string, string>> = {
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
const GOVERNMENT: Readonly<Record<string, string>> = {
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

const ECONOMY: Readonly<Record<string, string>> = {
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

const SECURITY: Readonly<Record<string, string>> = {
  High: '$system_security_high;',
  Medium: '$system_security_medium;',
  Low: '$system_security_low;',
  Anarchy: '$galaxy_map_info_state_anarchy;',
  Lawless: '$galaxy_map_info_state_lawless;',
  'High Criminal': '$galaxy_map_security_high_criminal;',
  'Medium Criminal': '$galaxy_map_security_medium_criminal;',
  'Low Criminal': '$galaxy_map_security_low_criminal;',
}

const STATE: Readonly<Record<string, string>> = {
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

// Colonisation sites Spansh lists by name, some with a plain government
const CONSTRUCTION_SITE = /^(Planetary|Orbital) Construction Site:/

// Station types the BGS tracks; null means skip (carriers, colonisation depots)
const STATION_TYPE: Readonly<Record<string, string | null>> = {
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
  'Mega ship': 'MegaShip',
  'Space Construction Depot': null,
  'Planetary Construction Depot': null,
}

const SERVICE: Readonly<Record<string, string | null>> = {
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
 * `field` and returned as undefined; null means "known, but not BGS data".
 */
function lookup<T extends string | null>(
  table: Readonly<Record<string, T>>,
  field: string,
  value: string | null | undefined,
  unknown: UnknownValues,
): T | undefined {
  if (value === undefined || value === null) return undefined
  if (Object.hasOwn(table, value)) return table[value]
  const key = `${field}: ${value}`
  unknown[key] = (unknown[key] ?? 0) + 1
  return undefined
}

function states(list: SpanshState[] | undefined, field: string, unknown: UnknownValues): { State: string }[] {
  return (list ?? []).flatMap((s) => {
    const state = lookup(STATE, field, s.state, unknown)
    return state ? [{ State: state }] : []
  })
}

function trendingStates(
  list: SpanshState[] | undefined,
  field: string,
  unknown: UnknownValues,
): { State: string; Trend: number }[] {
  return (list ?? []).flatMap((s) => {
    const state = lookup(STATE, field, s.state, unknown)
    return state ? [{ State: state, Trend: s.trend ?? 0 }] : []
  })
}

/** The FSDJump-like message for a system, or the reason it is skipped. */
export function toJumpMessage(record: SpanshRecord, unknown: UnknownValues = {}): JumpResult {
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

  const messageFactions: JumpMessageInput['Factions'] = []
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
      ...(f.influence === undefined ? {} : { Influence: f.influence }),
      Happiness: '', // not in Spansh dumps: stored as "none"
      ActiveStates: states(source.activeStates, 'active state', unknown),
      PendingStates: trendingStates(source.pendingStates, 'pending state', unknown),
      RecoveringStates: trendingStates(source.recoveringStates, 'recovering state', unknown),
    })
  }
  const controllingFaction = messageFactions.find((f) => f.Name === controlling.name)
  if (!controllingFaction) return { skip: 'controlling-faction-missing' }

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
      SystemSecondEconomy: `$economy_${secondEconomy ?? 'None'};`,
      SystemGovernment: `$government_${government};`,
      SystemSecurity: security,
      Population: record.population ?? 0,
      SystemFaction: { Name: controlling.name, FactionState: controllingFaction.FactionState },
      Factions: messageFactions,
      Conflicts: [], // not in Spansh dumps
      ...powerplayFields(record),
    },
  }
}

/**
 * Every station of a system record (orbital ones and those on bodies). A station on a
 * body without its own distance gets the body's distance from the arrival star.
 */
export function stationsOf(record: SpanshRecord): SpanshStation[] {
  const stations = [...(record.stations ?? [])]
  for (const body of record.bodies ?? []) {
    for (const station of body.stations ?? []) {
      stations.push({
        ...(body.distanceToArrival === undefined ? {} : { distanceToArrival: body.distanceToArrival }),
        ...station,
        onBody: true,
      })
    }
  }
  return stations
}

/**
 * Docked-like messages for a system's stations (ApproachSettlement-like for surface settlements
 * without a type), and the stations left out by reason.
 */
export function toDockMessages(record: SpanshRecord, unknown: UnknownValues = {}): DockResult {
  const messages: DockResult['messages'] = []
  const skipped: Record<string, number> = {}
  const skip = (reason: string): void => {
    skipped[reason] = (skipped[reason] ?? 0) + 1
  }
  const factionAllegiance = new Map((record.factions ?? []).map((f) => [f.name, f.allegiance]))
  const bgsFactions = new Set(
    (record.factions ?? []).map((f) => f.name).filter((name) => !nonBGSFactions.includes(name)),
  )

  for (const s of stationsOf(record)) {
    // A surface settlement Spansh lists without a type (most Odyssey settlements): imported as
    // the game's approach message has it, without a type or distance, which the listener
    // stores as for EDDN's ApproachSettlement until someone docks there
    const settlement = !s.type && s.onBody === true
    let type: string | null | undefined
    if (s.type) {
      type = lookup(STATION_TYPE, 'station type', s.type, unknown)
      if (type === null) {
        skip(`type ${s.type}`)
        continue
      }
      if (!type) {
        skip('unknown-type')
        continue
      }
    } else if (!settlement) {
      skip('no-type')
      continue
    }
    // Megaships count only when a faction of the system owns them (as the listener decides)
    if (
      type === 'MegaShip' &&
      (!s.controllingFaction ||
        !bgsFactions.has(s.controllingFaction) ||
        nonBGSStationOwners.includes(s.controllingFaction))
    ) {
      skip('megaship not owned by a system faction')
      continue
    }
    // Colonisation builds, not yet part of the BGS (some sites keep a plain government)
    if (s.government === 'Megaconstruction' || CONSTRUCTION_SITE.test(s.name)) {
      skip('under construction')
      continue
    }
    // A docked station needs a distance (0 would read as missing); a settlement has none
    if (
      !s.controllingFaction ||
      !s.updateTime ||
      !s.government ||
      !s.primaryEconomy ||
      (!settlement && !s.distanceToArrival)
    ) {
      skip(settlement ? 'settlement incomplete' : 'incomplete')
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
    const economies = Object.entries(s.economies ?? {}).flatMap(([name, share]) => {
      const e = lookup(ECONOMY, 'economy', name, unknown)
      // Spansh gives proportions as percentages; the journal uses fractions
      return e ? [{ Name: `$economy_${e};`, Proportion: share / 100 }] : []
    })
    const services = [
      ...new Set(
        (s.services ?? []).flatMap((name) => {
          const service = lookup(SERVICE, 'service', name, unknown)
          return service ? [service] : []
        }),
      ),
    ]

    const station = {
      timestamp: s.updateTime,
      StarSystem: record.name,
      SystemAddress: record.id64,
      StarPos: [record.coords.x, record.coords.y, record.coords.z] as [number, number, number],
      MarketID: s.id,
      StationFaction: { Name: s.controllingFaction, FactionState: state },
      StationGovernment: `$government_${government};`,
      StationAllegiance: allegiance,
      StationEconomy: `$economy_${economy};`,
      StationEconomies: economies,
      StationServices: services,
    }
    messages.push({
      header: SOFTWARE,
      message:
        type && s.distanceToArrival
          ? {
              ...station,
              event: 'Docked',
              StationName: s.name,
              StationType: type,
              DistFromStarLS: s.distanceToArrival,
            }
          : { ...station, event: 'ApproachSettlement', Name: s.name },
    })
  }
  return { messages, skipped }
}

interface Message<T> {
  message: T
  header: MessageHeader
}

/** The commodity/3, outfitting and shipyard messages of a record's stations. */
export interface StockMessages {
  markets: Message<MarketMessage>[]
  outfitting: Message<OutfittingMessage>[]
  shipyards: Message<ShipyardMessage>[]
  /** prohibited commodity names no commodity has, as "prohibited: name" → count */
  unknown: UnknownValues
}

/**
 * The market, outfitting and shipyard of each station in `marketIds` (the stations
 * toDockMessages imported), as EDDN's commodity/3, outfitting/2 and shipyard/2 messages. Spansh
 * has no mean prices or demand and stock brackets: the mean price is sent as 0, which the
 * galactic average leaves out, and the brackets as "" (stored as none, which the API leaves
 * out). Spansh names prohibited goods; `symbolOf` turns a name into the symbol EDDN sends.
 */
export function toStockMessages(
  record: SpanshRecord,
  marketIds: ReadonlySet<number>,
  symbolOf: (name: string) => string | undefined,
): StockMessages {
  const result: StockMessages = { markets: [], outfitting: [], shipyards: [], unknown: {} }
  for (const s of stationsOf(record)) {
    if (!marketIds.has(s.id)) continue
    const station = { systemName: record.name, stationName: s.name, marketId: s.id }
    const market = s.market
    if (market?.updateTime && (market.commodities?.length || market.prohibitedCommodities?.length)) {
      const prohibited = (market.prohibitedCommodities ?? []).flatMap((name) => {
        const symbol = symbolOf(name)
        if (symbol) return [symbol]
        const key = `prohibited: ${name}`
        result.unknown[key] = (result.unknown[key] ?? 0) + 1
        return []
      })
      result.markets.push({
        header: SOFTWARE,
        message: {
          ...station,
          timestamp: market.updateTime,
          commodities: (market.commodities ?? []).map((c) => ({
            name: c.symbol,
            meanPrice: 0,
            buyPrice: c.buyPrice ?? 0,
            stock: c.supply ?? 0,
            stockBracket: '',
            sellPrice: c.sellPrice ?? 0,
            demand: c.demand ?? 0,
            demandBracket: '',
          })),
          prohibited,
        },
      })
    }
    if (s.outfitting?.updateTime && s.outfitting.modules?.length) {
      result.outfitting.push({
        header: SOFTWARE,
        message: { ...station, timestamp: s.outfitting.updateTime, modules: s.outfitting.modules.map((m) => m.symbol) },
      })
    }
    if (s.shipyard?.updateTime && s.shipyard.ships?.length) {
      result.shipyards.push({
        header: SOFTWARE,
        message: { ...station, timestamp: s.shipyard.updateTime, ships: s.shipyard.ships.map((ship) => ship.symbol) },
      })
    }
  }
  return result
}

/** Parse one line of a Spansh dump (a JSON array written one record per line). */
export function parseLine(line: string): SpanshRecord | null {
  const text = line.trim().replace(/,$/, '')
  if (text === '' || text === '[' || text === ']') return null
  return JSON.parse(text) as SpanshRecord
}
