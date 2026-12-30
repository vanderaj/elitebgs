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

// Station outfitting (EDDN outfitting/2 and outfitting/3) and shipyards (shipyard/2): what
// each station sells, as of its latest report, with a snapshot of its situation then, as for
// markets. Neither message has stock, so a station keeps one list of module (or ship) ids. Rows
// nobody has reported for 30 days are deleted. Stations the listener doesn't know (fleet
// carriers, construction sites) are turned away.

import type { OutfittingData } from '../data/outfitting.ts'
import type { OutfittingMessage, ShipyardMessage } from '../eddn/messages.ts'
import { MARKET_RETENTION_DAYS, unknownStation } from './markets.ts'
import { MessageRejected } from './rejections.ts'

/** The EDDN schemas of outfitting messages: v2 lists symbols, v3 adds ids and prices. */
export const OUTFITTING_SCHEMAS = [
  'https://eddn.edcd.io/schemas/outfitting/2',
  'https://eddn.edcd.io/schemas/outfitting/3',
] as const
/** The EDDN schema of shipyard messages. */
export const SHIPYARD_SCHEMA = 'https://eddn.edcd.io/schemas/shipyard/2'

const RETENTION_MS = MARKET_RETENTION_DAYS * 24 * 60 * 60 * 1000

/** Outfitting and shipyards stored and deleted since startup, for /health. */
export const outfittingStatus = {
  outfittingStored: 0,
  shipyardsStored: 0,
  deleted: 0,
  lastDeletionAt: null as string | null,
}

// The symbols EDDN sends, in lower case (hpt_pulselaser_fixed_small, cobramkiii). Anything
// else is left out, so a sender can't add arbitrary text to the modules or ships table.
const SYMBOL = /^[a-z0-9_]{1,64}$/
// EDDN's own rule for outfitting symbols: hardpoints, utility and internal modules, armour
const MODULE = /^(hpt_|int_)|_armour_/

export interface OutfittingContext {
  readonly data: OutfittingData
  readonly now: () => number
}

/**
 * The module symbols an outfitting message lists, in lower case, without repeats. outfitting/3
 * also lists pre-engineered modules sold only for merc coins, under a regular module's symbol:
 * those are left out, as they don't mean the regular module is sold. outfitting/2 can't tell
 * them apart.
 */
export function moduleSymbols(message: OutfittingMessage): string[] {
  const symbols = new Set<string>()
  for (const module of message.modules) {
    if (typeof module !== 'string' && module.BuyPrice === 0 && module.BuyMercCoinsPrice > 0) continue
    const symbol = (typeof module === 'string' ? module : module.Name).toLowerCase()
    if (SYMBOL.test(symbol) && MODULE.test(symbol)) symbols.add(symbol)
  }
  return [...symbols]
}

/** The ship symbols a shipyard message lists, in lower case, without repeats. */
export function shipSymbols(message: ShipyardMessage): string[] {
  return [...new Set(message.ships.map((ship) => ship.toLowerCase()))].filter((symbol) => SYMBOL.test(symbol))
}

/** Store a checked outfitting message, or throw MessageRejected saying why not. */
export async function storeOutfitting(context: OutfittingContext, message: OutfittingMessage): Promise<void> {
  if (await store(context, 'outfitting', message, moduleSymbols(message))) outfittingStatus.outfittingStored++
}

/** Store a checked shipyard message, or throw MessageRejected saying why not. */
export async function storeShipyard(context: OutfittingContext, message: ShipyardMessage): Promise<void> {
  if (await store(context, 'shipyard', message, shipSymbols(message))) outfittingStatus.shipyardsStored++
}

async function store(
  context: OutfittingContext,
  what: 'outfitting' | 'shipyard',
  message: OutfittingMessage | ShipyardMessage,
  symbols: string[],
): Promise<boolean> {
  const { data } = context
  if (Date.parse(message.timestamp) < context.now() - RETENTION_MS) {
    throw new MessageRejected(`${what}-too-old`, `${what} older than ${String(MARKET_RETENTION_DAYS)} days`)
  }
  const marketId = String(message.marketId)
  const snapshot = await data.stationSnapshot(marketId)
  if (!snapshot) throw unknownStation(message, what)
  const found = await data.symbolIds(what === 'outfitting' ? 'modules' : 'ships', symbols)
  const ids = [...new Set(found.values())].sort((a, b) => a - b)
  const record = { ...snapshot, market_id: marketId, updated_at: message.timestamp, ids }
  const stored = await data.inTransaction(() =>
    what === 'outfitting' ? data.saveOutfitting(record) : data.saveShipyard(record),
  )
  if (!stored) throw new MessageRejected(`${what}-not-newer`, `${what} of ${marketId} already has newer data`)
  return true
}

/**
 * Delete outfitting and shipyards not reported for MARKET_RETENTION_DAYS, a batch at a time.
 * Returns how many rows it deleted.
 */
export async function deleteOldOutfitting(context: OutfittingContext, batch = 1000): Promise<number> {
  const cutoff = new Date(context.now() - RETENTION_MS)
  let total = 0
  for (const table of ['outfitting', 'shipyards'] as const) {
    for (;;) {
      const deleted = await context.data.deleteBefore(table, cutoff, batch)
      total += deleted
      if (deleted < batch) break
    }
  }
  outfittingStatus.deleted += total
  outfittingStatus.lastDeletionAt = new Date(context.now()).toISOString()
  return total
}
