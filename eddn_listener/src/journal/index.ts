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

// Stores EDDN journal messages: systems and their factions (FSDJump, Location, CarrierJump),
// stations (Docked, and approachsettlement's ApproachSettlement) and installations
// (fsssignaldiscovered's FSSSignalDiscovered, and conflict stakes), and stations' latest
// markets (commodity/3, in markets.ts) and outfitting and shipyards (outfitting/2 and /3,
// shipyard/2, in outfitting.ts), none of which keep history. Each journal message updates
// the current-state records and, when something changed, appends history entries, in one
// transaction. The parts live in this folder:
// checks (shape, software, timestamp), systems, factions, conflicts, stations, and the
// comparisons with stored data (compare.ts); this class runs them in order.

import { reportError } from '../bugsnag.ts'
import { listenerData, type ListenerData } from '../data/listener.ts'
import { marketData, type MarketData } from '../data/markets.ts'
import { outfittingData, type OutfittingData } from '../data/outfitting.ts'
import type { DockMessage, JumpMessage, SignalMessage, StationMessage } from '../eddn/messages.ts'
import { nonBGSFactions } from '../non-bgs-factions.ts'
import {
  checkApproachSettlement,
  checkDockMessage,
  checkJumpMessage,
  checkMarketMessage,
  checkOutfittingMessage,
  checkShipyardMessage,
  checkSignalMessage,
  isLiveGameVersion,
} from './checks.ts'
import { findAssetsAtStake, systemConflicts } from './conflicts.ts'
import type { JournalContext } from './context.ts'
import { findOrCreateFactions, saveFactions, systemFactionRefs } from './factions.ts'
import { deleteOldMarkets, storeMarket } from './markets.ts'
import { deleteOldOutfitting, storeOutfitting, storeShipyard } from './outfitting.ts'
import { countRejection, failures, MessageRejected } from './rejections.ts'
import { findOrCreateStation, saveStation, stationServices } from './stations.ts'
import { findOrCreateSystem, saveSystem } from './systems.ts'

export { MARKET_RETENTION_DAYS, MARKET_SCHEMA, marketStatus } from './markets.ts'
export { OUTFITTING_SCHEMAS, SHIPYARD_SCHEMA, outfittingStatus } from './outfitting.ts'
export { failures, MessageRejected, rejections } from './rejections.ts'
export { correctCoordinates } from './systems.ts'

/** The EDDN schemas whose messages the journal handles. */
export const JOURNAL_SCHEMAS: readonly string[] = [
  'https://eddn.edcd.io/schemas/journal/1',
  'https://eddn.edcd.io/schemas/approachsettlement/1',
  'https://eddn.edcd.io/schemas/fsssignaldiscovered/1',
]

const JUMP_EVENTS = new Set(['FSDJump', 'Location', 'CarrierJump'])
const INSTALLATION = 'Installation'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export interface JournalOptions {
  /** The current time in ms. Tests replace it to replay old messages as if they were live. */
  now?: () => number
  /** Recorded as updated_by in history. The Spansh importer sets 'Spansh'. */
  source?: string
  /** A trusted source (the Spansh importer) skips the software checks, not the timestamp check. */
  trustedSource?: boolean
  /** Database access; tests pass one with a failing write */
  data?: ListenerData
  /** Market database access */
  markets?: MarketData
  /** Outfitting and shipyard database access */
  outfitting?: OutfittingData
}

export class Journal {
  readonly now: () => number
  readonly source: string
  readonly trustedSource: boolean
  readonly #data: ListenerData
  readonly #markets: MarketData
  readonly #outfitting: OutfittingData
  readonly #context: JournalContext

  constructor(options: JournalOptions = {}) {
    this.now = options.now ?? (() => Date.now())
    this.source = options.source ?? 'EDDN'
    this.trustedSource = options.trustedSource ?? false
    this.#data = options.data ?? listenerData
    this.#markets = options.markets ?? marketData
    this.#outfitting = options.outfitting ?? outfittingData
    this.#context = { data: this.#data, now: this.now, source: this.source }
  }

  /** Store one journal message (the envelope's message and header). Never throws. */
  async trackSystem(message: unknown, header: unknown): Promise<void> {
    // Game versions below 4 (or none) come from the separate Legacy galaxy or from
    // clients too old to say: their BGS data doesn't belong with the live galaxy's.
    if (!isLiveGameVersion(header)) {
      countRejection('legacy-game-version')
      return
    }
    if (!isRecord(message)) {
      countRejection('invalid-message')
      return
    }
    if (typeof message.event === 'string' && JUMP_EVENTS.has(message.event)) {
      await this.#handle(message, () => this.#trackJump(message, header))
    }
    if (message.event === 'Docked' || (message.event === 'Location' && message.Docked)) {
      await this.#handle(message, () => this.#trackDock(message, header))
    }
    if (message.event === 'ApproachSettlement') {
      await this.#handle(message, () => this.#trackApproach(message, header))
    }
    if (message.event === 'FSSSignalDiscovered') {
      await this.#handle(message, () => this.#trackSignals(message, header))
    }
  }

  /** Store one commodity/3 market message (the envelope's message and header). Never throws. */
  async trackMarket(message: unknown, header: unknown): Promise<void> {
    if (!isLiveGameVersion(header)) {
      countRejection('legacy-game-version')
      return
    }
    await this.#handle(message, async () => {
      const checked = await checkMarketMessage(message, header, this.#checkOptions())
      await storeMarket({ data: this.#markets, now: this.now }, checked)
    })
  }

  /** Store one outfitting/2 or outfitting/3 message (the envelope's message and header). Never throws. */
  async trackOutfitting(message: unknown, header: unknown): Promise<void> {
    if (!isLiveGameVersion(header)) {
      countRejection('legacy-game-version')
      return
    }
    await this.#handle(message, async () => {
      const checked = await checkOutfittingMessage(message, header, this.#checkOptions())
      await storeOutfitting({ data: this.#outfitting, now: this.now }, checked)
    })
  }

  /** Store one shipyard/2 message (the envelope's message and header). Never throws. */
  async trackShipyard(message: unknown, header: unknown): Promise<void> {
    if (!isLiveGameVersion(header)) {
      countRejection('legacy-game-version')
      return
    }
    await this.#handle(message, async () => {
      const checked = await checkShipyardMessage(message, header, this.#checkOptions())
      await storeShipyard({ data: this.#outfitting, now: this.now }, checked)
    })
  }

  /** Delete the outfitting and shipyards nobody has reported for MARKET_RETENTION_DAYS. Returns how many. */
  deleteOldOutfitting(): Promise<number> {
    return deleteOldOutfitting({ data: this.#outfitting, now: this.now })
  }

  /** Delete the markets nobody has reported for MARKET_RETENTION_DAYS. Returns how many. */
  deleteOldMarkets(): Promise<number> {
    return deleteOldMarkets({ data: this.#markets, now: this.now })
  }

  async #handle(message: unknown, track: () => Promise<void>): Promise<void> {
    try {
      await track()
    } catch (err) {
      if (err instanceof MessageRejected) {
        countRejection(err.reason)
      } else {
        failures.count++
        reportError(err, { metaData: { message } })
      }
    }
  }

  /** Check an FSDJump, Location or CarrierJump message, and fill in its defaults. */
  checkMessageJump(raw: unknown, rawHeader: unknown): Promise<JumpMessage> {
    return checkJumpMessage(raw, rawHeader, this.#checkOptions())
  }

  /** Check a Docked (or docked Location) message, and fill in its defaults. */
  checkMessageDock(raw: unknown, rawHeader: unknown): Promise<DockMessage> {
    return checkDockMessage(raw, rawHeader, this.#checkOptions())
  }

  /** Check an FSSSignalDiscovered message. */
  checkMessageSignals(raw: unknown, rawHeader: unknown): Promise<SignalMessage> {
    return checkSignalMessage(raw, rawHeader, this.#checkOptions())
  }

  /** Check an ApproachSettlement message, and turn it into a station message. */
  checkMessageApproach(raw: unknown, rawHeader: unknown): Promise<StationMessage> {
    return checkApproachSettlement(raw, rawHeader, this.#checkOptions())
  }

  #checkOptions() {
    return { data: this.#data, now: this.now, trustedSource: this.trustedSource }
  }

  async #trackJump(raw: Record<string, unknown>, header: unknown): Promise<void> {
    const checked = await this.checkMessageJump(raw, header)
    // Leave out factions that don't take part in the BGS: the non-BGS operators, and factions
    // listed with 0 influence. The game lists some of those after they have gone (upstream #234),
    // so they count as absent, except a controlling faction (a new colony's can start at 0) and
    // one in a conflict, which the conflicts refer to.
    const controlling = checked.SystemFaction.Name.toLowerCase()
    const inConflict = new Set(
      checked.Conflicts.flatMap((c) => [c.Faction1.Name.toLowerCase(), c.Faction2.Name.toLowerCase()]),
    )
    const message: JumpMessage = {
      ...checked,
      Factions: checked.Factions.filter((faction) => {
        if (nonBGSFactions.includes(faction.Name)) return false
        const nameLower = faction.Name.toLowerCase()
        return faction.Influence !== 0 || nameLower === controlling || inConflict.has(nameLower)
      }),
    }
    // No BGS without minor factions, nor in systems run from a prison megaship (government
    // Prison, controlled by e.g. the Independent Detention Foundation). A non-BGS faction in
    // control is not enough on its own: the Pilots' Federation runs Shinrarta Dezhra.
    if (message.Factions.length === 0 || message.SystemGovernment.toLowerCase() === '$government_prison;') {
      throw new MessageRejected('no-bgs-factions', 'System has no BGS factions')
    }
    const context = this.#context
    await this.#data.inTransaction(async () => {
      const system = await findOrCreateSystem(context, message)
      const factions = await findOrCreateFactions(context, message, system._id)
      const factionArray = systemFactionRefs(message, factions)
      const assets = await findAssetsAtStake(context, message, system._id, factions)
      const conflictsArray = systemConflicts(message, factions, assets, system._id)
      const updatedSystem = await saveSystem(context, message, system, factionArray, conflictsArray)
      // Undefined when the system already has newer data. Then the message's factions are
      // stale too: updating them from it would remove factions that have arrived since, or
      // add back ones that have left.
      if (updatedSystem) await saveFactions(context, message, factions, assets, updatedSystem)
    })
  }

  async #trackDock(raw: Record<string, unknown>, header: unknown): Promise<void> {
    await this.#trackStation(await this.checkMessageDock(raw, header))
  }

  async #trackApproach(raw: Record<string, unknown>, header: unknown): Promise<void> {
    await this.#trackStation(await this.checkMessageApproach(raw, header))
  }

  /**
   * Record the installations among a system's signals. Names that are a station of the
   * system are left out: some surface settlements are signalled as installations too.
   */
  async #trackSignals(raw: Record<string, unknown>, header: unknown): Promise<void> {
    const message = await this.checkMessageSignals(raw, header)
    const signals = new Map<string, { name: string; time: string }>()
    for (const signal of message.signals) {
      const name = signal.SignalName.trim()
      // Names still in the game's $key; form weren't localised: nothing to show
      if (signal.SignalType !== INSTALLATION || name === '' || name.startsWith('$')) continue
      signals.set(name.toLowerCase(), { name, time: signal.timestamp })
    }
    if (signals.size === 0) return
    const data = this.#data
    await data.inTransaction(async () => {
      const system = await data.findSystemByAddress(String(message.SystemAddress))
      if (!system) {
        throw new MessageRejected(
          'installation-system-unknown',
          `System for installation not present: ${message.StarSystem}`,
        )
      }
      const stations = await data.findStationsInSystem(system._id, [...signals.keys()])
      for (const [nameLower, signal] of signals) {
        if (stations.some((station) => station.name_lower === nameLower)) continue
        await data.sightInstallation({ systemId: system._id, name: signal.name, seenIn: 'signal', time: signal.time })
      }
    })
  }

  async #trackStation(message: StationMessage): Promise<void> {
    const serviceArray = stationServices(message)
    const context = this.#context
    await this.#data.inTransaction(async () => {
      const { station, faction } = await findOrCreateStation(context, message)
      await saveStation(context, message, station, faction, serviceArray)
    })
  }
}
