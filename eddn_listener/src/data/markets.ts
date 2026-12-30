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

// The listener's market queries: each station's latest market (markets) and its
// commodities (market_commodities), and the commodities themselves. Like listener.ts, every
// query goes through queryRunner(), so inside inTransaction() it joins the open transaction.

import { sql } from 'kysely'

import {
  inTransaction as runInTransaction,
  json,
  queryRunner,
  type ActiveState,
  type FactionId,
  type TrendingState,
} from '@elitebgs/db'

import { db } from '../db.ts'

const q = () => queryRunner(db)

/** A known station's situation now: what a market's snapshot records. */
export interface MarketSnapshot {
  controlling_minor_faction_id: FactionId | null
  owner_active_states: ActiveState[]
  owner_pending_states: TrendingState[]
  system_security: string | null
  system_government: string | null
  system_population: string | null
}

/** A market as the listener stores it. */
export interface MarketRecord extends MarketSnapshot {
  market_id: string
  updated_at: string
  prohibited: string[] | null
}

/** One commodity of a market, by commodity id. */
export interface MarketCommodityRecord {
  commodity_id: number
  buy_price: number
  sell_price: number
  mean_price: number
  stock: number
  stock_bracket: number | null
  demand: number
  demand_bracket: number | null
  status_flags: string[] | null
}

/**
 * The station with this market id (its owner, the owner's states in its system, and the
 * system's security, government and population), or null if the listener doesn't know it.
 */
async function marketSnapshot(marketId: string): Promise<MarketSnapshot | null> {
  const row = await q()
    .selectFrom('stations as st')
    .leftJoin('systems as sy', 'sy._id', 'st.system_id')
    .leftJoin('faction_presence as fp', (join) =>
      join.onRef('fp.system_id', '=', 'st.system_id').onRef('fp.faction_id', '=', 'st.controlling_minor_faction_id'),
    )
    .select([
      'st.controlling_minor_faction_id',
      'fp.active_states',
      'fp.pending_states',
      'sy.security',
      'sy.government',
      'sy.population',
    ])
    .where('st.market_id', '=', marketId)
    .executeTakeFirst()
  if (!row) return null
  return {
    controlling_minor_faction_id: row.controlling_minor_faction_id,
    owner_active_states: row.active_states ?? [],
    owner_pending_states: row.pending_states ?? [],
    system_security: row.security,
    system_government: row.government,
    system_population: row.population,
  }
}

// Symbol to id. Commodities are only ever added, so ids never go stale.
const commodityCache = new Map<string, number>()

/** At most this many commodities a message may add: new ones come with game updates, a few at a time. */
const MAX_NEW_COMMODITIES = 10

/**
 * The ids of these commodity symbols, adding up to MAX_NEW_COMMODITIES not yet known (with no
 * name). A symbol it doesn't add is missing from the result. Call it outside a market's
 * transaction: an added commodity is then committed before any market refers to it, and the
 * cache never holds an id that a rollback took away.
 */
async function commodityIds(symbols: readonly string[]): Promise<Map<string, number>> {
  const missing = () => [...new Set(symbols)].filter((symbol) => !commodityCache.has(symbol))
  if (missing().length > 0) {
    for (const row of await q().selectFrom('commodities').select(['id', 'symbol']).execute()) {
      commodityCache.set(row.symbol, row.id)
    }
  }
  const unknown = missing().slice(0, MAX_NEW_COMMODITIES)
  if (unknown.length > 0) {
    await q()
      .insertInto('commodities')
      .values(unknown.map((symbol) => ({ symbol })))
      .onConflict((oc) => oc.column('symbol').doNothing())
      .execute()
    const rows = await q().selectFrom('commodities').select(['id', 'symbol']).where('symbol', 'in', unknown).execute()
    for (const row of rows) commodityCache.set(row.symbol, row.id)
  }
  const ids = new Map<string, number>()
  for (const symbol of symbols) {
    const id = commodityCache.get(symbol)
    if (id !== undefined) ids.set(symbol, id)
  }
  return ids
}

/** Each named commodity's symbol by its lower-case name (Spansh names prohibited goods). */
async function commoditySymbolsByName(): Promise<Map<string, string>> {
  const rows = await q().selectFrom('commodities').select(['symbol', 'name']).where('name', 'is not', null).execute()
  return new Map(rows.flatMap((row) => (row.name ? [[row.name.toLowerCase(), row.symbol] as const] : [])))
}

/** Forget the cached commodity ids (tests that recreate the schema). */
function forgetCommodities(): void {
  commodityCache.clear()
}

/**
 * Store a station's market unless the stored one is as new or newer. Its commodities replace
 * the stored ones: those it doesn't list are deleted, and rows whose values are unchanged are
 * left alone (most of a market's prices don't move between two messages). Returns whether
 * the market was stored. Run it in a transaction.
 */
async function saveMarket(market: MarketRecord, commodities: readonly MarketCommodityRecord[]): Promise<boolean> {
  const values = {
    ...market,
    owner_active_states: json(market.owner_active_states),
    owner_pending_states: json(market.owner_pending_states),
  }
  const stored = await q()
    .insertInto('markets')
    .values(values)
    .onConflict((oc) =>
      oc
        .column('market_id')
        .doUpdateSet((eb) => ({
          updated_at: eb.ref('excluded.updated_at'),
          prohibited: eb.ref('excluded.prohibited'),
          controlling_minor_faction_id: eb.ref('excluded.controlling_minor_faction_id'),
          owner_active_states: eb.ref('excluded.owner_active_states'),
          owner_pending_states: eb.ref('excluded.owner_pending_states'),
          system_security: eb.ref('excluded.system_security'),
          system_government: eb.ref('excluded.system_government'),
          system_population: eb.ref('excluded.system_population'),
        }))
        .where('markets.updated_at', '<', (eb) => eb.ref('excluded.updated_at')),
    )
    .returning('market_id')
    .executeTakeFirst()
  if (!stored) return false

  const ids = commodities.map((commodity) => commodity.commodity_id)
  await q()
    .deleteFrom('market_commodities')
    .where('market_id', '=', market.market_id)
    .$if(ids.length > 0, (qb) => qb.where('commodity_id', 'not in', ids))
    .execute()
  if (commodities.length === 0) return true
  await q()
    .insertInto('market_commodities')
    .values(commodities.map((commodity) => ({ market_id: market.market_id, ...commodity })))
    .onConflict((oc) =>
      oc
        .columns(['market_id', 'commodity_id'])
        .doUpdateSet((eb) => ({
          buy_price: eb.ref('excluded.buy_price'),
          sell_price: eb.ref('excluded.sell_price'),
          mean_price: eb.ref('excluded.mean_price'),
          stock: eb.ref('excluded.stock'),
          stock_bracket: eb.ref('excluded.stock_bracket'),
          demand: eb.ref('excluded.demand'),
          demand_bracket: eb.ref('excluded.demand_bracket'),
          status_flags: eb.ref('excluded.status_flags'),
        }))
        // An unchanged row isn't rewritten, which spares the table a dead row per commodity
        .where(
          sql<boolean>`(market_commodities.buy_price, market_commodities.sell_price, market_commodities.mean_price,
            market_commodities.stock, market_commodities.stock_bracket, market_commodities.demand,
            market_commodities.demand_bracket, market_commodities.status_flags)
          IS DISTINCT FROM (excluded.buy_price, excluded.sell_price, excluded.mean_price, excluded.stock,
            excluded.stock_bracket, excluded.demand, excluded.demand_bracket, excluded.status_flags)`,
        ),
    )
    .execute()
  return true
}

/**
 * Delete up to `limit` markets last seen before `cutoff` (their commodities go with them).
 * Returns how many it deleted, so a caller can repeat until none are left.
 */
async function deleteMarketsBefore(cutoff: Date, limit: number): Promise<number> {
  const result = await q()
    .deleteFrom('markets')
    .where('market_id', 'in', (eb) =>
      eb.selectFrom('markets').select('market_id').where('updated_at', '<', cutoff).limit(limit),
    )
    .executeTakeFirst()
  return Number(result.numDeletedRows)
}

/** Run fn in a transaction (joined by every query here); retried when it loses an insert race. */
async function inTransaction<T>(fn: () => Promise<T>): Promise<T> {
  return runInTransaction(db, fn)
}

export const marketData = Object.freeze({
  inTransaction,
  marketSnapshot,
  commodityIds,
  commoditySymbolsByName,
  forgetCommodities,
  saveMarket,
  deleteMarketsBefore,
})

export type MarketData = typeof marketData
