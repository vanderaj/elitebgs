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

// Station markets (EDDN commodity/3): only the latest market of each station is kept, with
// a snapshot of the station's situation when it was seen (its owner's states, the system's
// security, government and population), and markets nobody has reported for 30 days are
// deleted. Markets of stations the listener doesn't know are not stored: that leaves out
// fleet carriers and construction sites along with stations no Docked message has named.

import type { MarketCommodityRecord, MarketData } from '../data/markets.ts'
import type { MarketMessage } from '../eddn/messages.ts'
import { MessageRejected } from './rejections.ts'

/** The EDDN schema of market messages. */
export const MARKET_SCHEMA = 'https://eddn.edcd.io/schemas/commodity/3'

/** A market not reported for this long is deleted, and an older message is not stored. */
export const MARKET_RETENTION_DAYS = 30
const RETENTION_MS = MARKET_RETENTION_DAYS * 24 * 60 * 60 * 1000

/** Markets stored and deleted since startup, for /health. */
export const marketStatus = { stored: 0, deleted: 0, lastDeletionAt: null as string | null }

// The lower-case symbols EDDN sends (agronomictreatment). Anything else is left out, so a
// sender can't add arbitrary text to the commodities table.
const SYMBOL = /^[a-z0-9_]{1,64}$/
const BRACKET = (value: number | ''): number | null => (value === '' ? null : value)

export interface MarketContext {
  readonly data: MarketData
  readonly now: () => number
}

/** Store a checked market message, or throw MessageRejected saying why not. */
export async function storeMarket(context: MarketContext, message: MarketMessage): Promise<void> {
  const { data } = context
  if (Date.parse(message.timestamp) < context.now() - RETENTION_MS) {
    throw new MessageRejected('market-too-old', `Market older than ${String(MARKET_RETENTION_DAYS)} days`)
  }
  const marketId = String(message.marketId)
  const snapshot = await data.marketSnapshot(marketId)
  if (!snapshot) throw unknownStation(message)

  // One entry per commodity: the last, should a message repeat one
  const bySymbol = new Map<string, MarketMessage['commodities'][number]>()
  for (const commodity of message.commodities) {
    const symbol = commodity.name.toLowerCase()
    if (SYMBOL.test(symbol) && !idle(commodity)) bySymbol.set(symbol, commodity)
  }
  const ids = await data.commodityIds([...bySymbol.keys()])
  const commodities: MarketCommodityRecord[] = []
  for (const [symbol, commodity] of bySymbol) {
    const id = ids.get(symbol)
    if (id === undefined) continue
    commodities.push({
      commodity_id: id,
      buy_price: commodity.buyPrice,
      sell_price: commodity.sellPrice,
      mean_price: commodity.meanPrice,
      stock: commodity.stock,
      stock_bracket: BRACKET(commodity.stockBracket),
      demand: commodity.demand,
      demand_bracket: BRACKET(commodity.demandBracket),
      status_flags: symbols(commodity.statusFlags),
    })
  }
  const prohibited = symbols(message.prohibited)

  const stored = await data.inTransaction(() =>
    data.saveMarket({ ...snapshot, market_id: marketId, updated_at: message.timestamp, prohibited }, commodities),
  )
  if (!stored) throw new MessageRejected('market-not-newer', `Market ${marketId} already has newer data`)
  marketStatus.stored++
}

// Names of what a market message can come from that the listener never stores as a station.
// CAPI messages say neither the station type nor, always, a carrier's docking access, so the
// name is all there is to go on; it only names the reason in /health.
const CARRIER_CALLSIGN = /^[A-Z0-9]{3}-[A-Z0-9]{3}$/
const CONSTRUCTION_SITE = /^(Orbital Construction Site|Planetary Construction Site):|^\$EXT_PANEL_ColonisationShip/

/**
 * Why a market (or outfitting, or shipyard: `what`) of a station the listener doesn't know is
 * turned away.
 */
export function unknownStation(
  message: { stationName: string; marketId: number },
  what: 'market' | 'outfitting' | 'shipyard' = 'market',
): MessageRejected {
  const label = what.charAt(0).toUpperCase() + what.slice(1)
  if (CARRIER_CALLSIGN.test(message.stationName)) {
    return new MessageRejected('fleet-carrier', `${label} of a fleet carrier`)
  }
  if (CONSTRUCTION_SITE.test(message.stationName)) {
    return new MessageRejected('construction-site', `${label} of a colonisation construction site`)
  }
  return new MessageRejected(`${what}-station-unknown`, `No station with market ${String(message.marketId)}`)
}

/**
 * A commodity the market neither buys nor sells and says nothing about (no producer or
 * consumer flag). CAPI markets list over 300 commodities, most of them idle: leaving those
 * out halves what is stored, and a commodity that isn't stored isn't traded there.
 */
function idle(commodity: MarketMessage['commodities'][number]): boolean {
  return commodity.demand === 0 && commodity.stock === 0 && !commodity.statusFlags?.length
}

/** Distinct lower-case symbols, sorted (anything that isn't a symbol left out), or null for none. */
function symbols(values: readonly string[] | undefined): string[] | null {
  const kept = [...new Set((values ?? []).map((value) => value.toLowerCase()))].filter((value) => SYMBOL.test(value))
  return kept.length > 0 ? kept.sort() : null
}

/**
 * Delete markets not reported for MARKET_RETENTION_DAYS, a batch at a time so no transaction
 * holds many rows. Returns how many it deleted.
 */
export async function deleteOldMarkets(context: MarketContext, batch = 1000): Promise<number> {
  const cutoff = new Date(context.now() - RETENTION_MS)
  let total = 0
  for (;;) {
    const deleted = await context.data.deleteMarketsBefore(cutoff, batch)
    total += deleted
    if (deleted < batch) break
  }
  marketStatus.deleted += total
  marketStatus.lastDeletionAt = new Date(context.now()).toISOString()
  return total
}
