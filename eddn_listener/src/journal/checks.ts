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

// Checking a message before anything is stored: its shape (the zod schemas), its software,
// and its timestamp. A failed check throws MessageRejected.

import semver from 'semver'

import type { ListenerData } from '../data/listener.ts'
import type { ListenerConfig } from '../data/records.ts'
import {
  approachSettlementSchema,
  dockMessageSchema,
  headerSchema,
  jumpMessageSchema,
  marketMessageSchema,
  outfittingMessageSchema,
  shipyardMessageSchema,
  signalMessageSchema,
  type DockMessage,
  type JumpMessage,
  type MarketMessage,
  type OutfittingMessage,
  type ShipyardMessage,
  type MessageHeader,
  type SignalMessage,
  type StationMessage,
} from '../eddn/messages.ts'
import { nonBGSFactions, nonBGSStationOwners } from '../non-bgs-factions.ts'
import { MessageRejected } from './rejections.ts'

const OLDEST_TIMESTAMP = new Date('2017-10-07T00:00:00Z')

export interface CheckOptions {
  readonly data: Pick<ListenerData, 'getListenerConfig'>
  readonly now: () => number
  /** A trusted source (the Spansh importer) skips the software checks, not the timestamp check */
  readonly trustedSource: boolean
}

const CONSTRUCTION_TYPES = new Set(['SpaceConstructionDepot', 'PlanetaryConstructionDepot'])
const CONSTRUCTION_GOVERNMENT = '$government_Megaconstruction;'
const COLONISATION_SHIP = '$EXT_PANEL_ColonisationShip'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/**
 * Reject a colonisation construction site before its shape is checked: depots often say
 * they are 0 ls from the star, which the schema would turn away as missing, and sites
 * should be counted as what they are. A site is gone once its station is built, so it is
 * never stored. Sites are the depot station types, the Megaconstruction government (depots,
 * "Construction Site" settlements) and the colonisation ship.
 */
function rejectConstructionSite(raw: unknown): void {
  if (!isRecord(raw)) return
  const { StationType: type, StationGovernment: government } = raw
  const name = raw.StationName ?? raw.Name
  if (
    (typeof type === 'string' && CONSTRUCTION_TYPES.has(type)) ||
    government === CONSTRUCTION_GOVERNMENT ||
    (typeof name === 'string' && name.startsWith(COLONISATION_SHIP))
  ) {
    throw new MessageRejected('construction-site', 'Message from a colonisation construction site')
  }
}

/**
 * Reject a fleet carrier before its shape is checked: carriers say they are 0 ls from the
 * star, or leave the distance out, which the schema turns away as invalid. Megaships go on:
 * the station handler keeps those a faction of their system owns.
 */
function rejectFleetCarrier(raw: unknown): void {
  if (isRecord(raw) && raw.StationType === 'FleetCarrier') {
    throw new MessageRejected('fleet-carrier', 'Message from Fleet Carrier')
  }
}

function rejectNonBGSOwner(owner: string): void {
  const ownerLower = owner.toLowerCase()
  if ([...nonBGSFactions, ...nonBGSStationOwners].some((name) => name.toLowerCase() === ownerLower)) {
    throw new MessageRejected('non-bgs-faction-station', 'Station owned by Non BGS Faction')
  }
}

function orDefault(value: string | undefined, fallback: string): string {
  return value === undefined || value === '' ? fallback : value
}

/**
 * Reject a jump into a system with no factions before its shape is checked: unpopulated
 * systems leave out the controlling faction and the factions list and send an empty
 * allegiance. They are most jumps, and nothing for the BGS, not broken messages.
 */
function rejectUnpopulated(raw: unknown): void {
  if (isRecord(raw) && (!Array.isArray(raw.Factions) || raw.Factions.length === 0)) {
    throw new MessageRejected('unpopulated', 'System has no factions')
  }
}

/** Check an FSDJump, Location or CarrierJump message, and fill in its defaults. */
export async function checkJumpMessage(raw: unknown, rawHeader: unknown, options: CheckOptions): Promise<JumpMessage> {
  rejectUnpopulated(raw)
  const parsed = jumpMessageSchema.safeParse(raw)
  const header = headerSchema.safeParse(rawHeader)
  if (!parsed.success || !header.success) throw new MessageRejected('invalid-message', 'Message is not valid')
  const controller = parsed.data.Factions.find((faction) => faction.Name === parsed.data.SystemFaction.Name)
  const message: JumpMessage = {
    ...parsed.data,
    SystemAllegiance: orDefault(parsed.data.SystemAllegiance, orDefault(controller?.Allegiance, 'Independent')),
    SystemFaction: {
      Name: parsed.data.SystemFaction.Name,
      FactionState: orDefault(parsed.data.SystemFaction.FactionState, 'None'),
    },
    Population: parsed.data.Population ?? 0,
    Conflicts: parsed.data.Conflicts ?? [],
  }
  await checkSoftwareAndTimestamp(message.timestamp, header.data, options)
  return message
}

/** Check a Docked (or docked Location) message, and fill in its defaults. */
export async function checkDockMessage(raw: unknown, rawHeader: unknown, options: CheckOptions): Promise<DockMessage> {
  rejectConstructionSite(raw)
  rejectFleetCarrier(raw)
  const parsed = dockMessageSchema.safeParse(raw)
  const header = headerSchema.safeParse(rawHeader)
  if (!parsed.success || !header.success) throw new MessageRejected('invalid-message', 'Message is not valid')
  const input = parsed.data
  rejectNonBGSOwner(input.StationFaction.Name)
  const message: DockMessage = {
    ...input,
    StationFaction: {
      Name: input.StationFaction.Name,
      FactionState: orDefault(input.StationFaction.FactionState, 'None'),
    },
    StationAllegiance: orDefault(input.StationAllegiance, 'Independent'),
  }
  await checkSoftwareAndTimestamp(message.timestamp, header.data, options)
  return message
}

/**
 * Check an ApproachSettlement message, and turn it into what the station handler reads: no
 * station type or distance (the message has neither).
 */
export async function checkApproachSettlement(
  raw: unknown,
  rawHeader: unknown,
  options: CheckOptions,
): Promise<StationMessage> {
  rejectConstructionSite(raw)
  // Guardian and other ancient sites: no market, no owner, nothing for the BGS
  if (isRecord(raw) && raw.MarketID === undefined) {
    throw new MessageRejected('settlement-without-market', 'Settlement has no market')
  }
  const parsed = approachSettlementSchema.safeParse(raw)
  const header = headerSchema.safeParse(rawHeader)
  if (!parsed.success || !header.success) throw new MessageRejected('invalid-message', 'Message is not valid')
  const input = parsed.data
  rejectNonBGSOwner(input.StationFaction.Name)
  const message: StationMessage = {
    timestamp: input.timestamp,
    StarSystem: input.StarSystem,
    SystemAddress: input.SystemAddress,
    MarketID: input.MarketID,
    StationName: input.Name,
    StationType: null,
    DistFromStarLS: null,
    StationFaction: {
      Name: input.StationFaction.Name,
      FactionState: orDefault(input.StationFaction.FactionState, 'None'),
    },
    StationGovernment: input.StationGovernment,
    StationAllegiance: orDefault(input.StationAllegiance, 'Independent'),
    StationEconomy: input.StationEconomy,
    StationEconomies: input.StationEconomies,
    StationServices: input.StationServices,
  }
  await checkSoftwareAndTimestamp(message.timestamp, header.data, options)
  return message
}

/**
 * Whether a header's game version is the live galaxy: 4 and later from the game's journal,
 * or CAPI-Live-* from the Companion API (CAPI-Legacy-* is the frozen Legacy galaxy). No
 * version means a client too old to say.
 */
export function isLiveGameVersion(header: unknown): boolean {
  const gameversion = isRecord(header) && typeof header.gameversion === 'string' ? header.gameversion : ''
  return gameversion.startsWith('CAPI-Live-') || Number.parseFloat(gameversion) >= 4
}

/**
 * Check a commodity/3 market message. Fleet carriers (which send their docking access) and
 * construction sites are turned away before the shape check, as for Docked.
 */
export async function checkMarketMessage(
  raw: unknown,
  rawHeader: unknown,
  options: CheckOptions,
): Promise<MarketMessage> {
  if (isRecord(raw)) {
    rejectConstructionSite({ StationType: raw.stationType, StationName: raw.stationName })
    if (raw.carrierDockingAccess !== undefined) rejectFleetCarrier({ StationType: 'FleetCarrier' })
    rejectFleetCarrier({ StationType: raw.stationType })
  }
  const parsed = marketMessageSchema.safeParse(raw)
  const header = headerSchema.safeParse(rawHeader)
  if (!parsed.success || !header.success) throw new MessageRejected('invalid-message', 'Message is not valid')
  await checkSoftwareAndTimestamp(parsed.data.timestamp, header.data, options)
  return parsed.data
}

/** Check an outfitting/2 or outfitting/3 message (the software and timestamp checks too). */
export async function checkOutfittingMessage(
  raw: unknown,
  rawHeader: unknown,
  options: CheckOptions,
): Promise<OutfittingMessage> {
  const parsed = outfittingMessageSchema.safeParse(raw)
  const header = headerSchema.safeParse(rawHeader)
  if (!parsed.success || !header.success) throw new MessageRejected('invalid-message', 'Message is not valid')
  await checkSoftwareAndTimestamp(parsed.data.timestamp, header.data, options)
  return parsed.data
}

/** Check a shipyard/2 message (the software and timestamp checks too). */
export async function checkShipyardMessage(
  raw: unknown,
  rawHeader: unknown,
  options: CheckOptions,
): Promise<ShipyardMessage> {
  const parsed = shipyardMessageSchema.safeParse(raw)
  const header = headerSchema.safeParse(rawHeader)
  if (!parsed.success || !header.success) throw new MessageRejected('invalid-message', 'Message is not valid')
  await checkSoftwareAndTimestamp(parsed.data.timestamp, header.data, options)
  return parsed.data
}

/** Check an FSSSignalDiscovered message (the software and timestamp checks too). */
export async function checkSignalMessage(
  raw: unknown,
  rawHeader: unknown,
  options: CheckOptions,
): Promise<SignalMessage> {
  const parsed = signalMessageSchema.safeParse(raw)
  const header = headerSchema.safeParse(rawHeader)
  if (!parsed.success || !header.success) throw new MessageRejected('invalid-message', 'Message is not valid')
  await checkSoftwareAndTimestamp(parsed.data.timestamp, header.data, options)
  return parsed.data
}

/**
 * Reject blacklisted software, versions below the configured minimum, software not on the
 * whitelist, and timestamps before 2017-10-07 or further in the future than time_offset allows.
 */
async function checkSoftwareAndTimestamp(
  timestamp: string,
  header: MessageHeader,
  options: CheckOptions,
): Promise<void> {
  const config = await options.data.getListenerConfig()
  if (options.trustedSource) {
    checkTimestamp(timestamp, config, options.now)
    return
  }
  const matches = (patterns: readonly string[]): boolean =>
    patterns.some((pattern) => new RegExp(pattern, 'i').test(header.softwareName))
  if (matches(config.blacklisted_software)) {
    throw new MessageRejected('blacklisted-software', `Message from blacklisted software ${header.softwareName}`)
  }
  // Minimum versions name the software exactly (case-insensitive); names such as
  // "E:D Market Connector [Windows]" are not regular expressions.
  const minimum = config.version_software.find(
    (software) => software.name.toLowerCase() === header.softwareName.toLowerCase(),
  )
  if (minimum) {
    const version = semver.coerce(header.softwareVersion)
    if (version === null) {
      throw new MessageRejected(
        'unparseable-software-version',
        `Message from unparseable version ${header.softwareVersion} software ${header.softwareName}`,
      )
    }
    const required = semver.coerce(minimum.version)
    if (required === null) throw new Error(`The minimum version for ${minimum.name} is not a version`)
    if (semver.lt(version, required)) {
      throw new MessageRejected(
        'old-software-version',
        `Message from old version ${header.softwareVersion} software ${header.softwareName}`,
      )
    }
  }
  if (!matches(config.whitelisted_software)) {
    throw new MessageRejected(
      'not-whitelisted-software',
      `Message not from whitelisted software ${header.softwareName}`,
    )
  }
  checkTimestamp(timestamp, config, options.now)
}

function checkTimestamp(timestamp: string, config: ListenerConfig, now: () => number): void {
  const messageTime = new Date(timestamp)
  const latest = new Date(now() + config.time_offset)
  if (messageTime < OLDEST_TIMESTAMP || messageTime > latest) {
    throw new MessageRejected('timestamp-out-of-range', 'Message timestamp too old or in the future')
  }
}
