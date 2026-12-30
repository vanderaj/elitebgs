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

// The listener's outfitting and shipyard queries: the modules (outfitting) and ships
// (shipyards) each station sells, as last reported, and the modules and ships themselves. Like
// markets.ts, every query goes through queryRunner(), so inside inTransaction() it joins the
// open transaction.

import { inTransaction as runInTransaction, json, queryRunner } from '@elitebgs/db'

import { db } from '../db.ts'
import { marketData, type MarketSnapshot } from './markets.ts'

const q = () => queryRunner(db)

/** What a station sells (modules or ships, by id), with its situation when it was seen. */
export interface StationStockRecord extends MarketSnapshot {
  market_id: string
  updated_at: string
  ids: number[]
}

type Catalogue = 'modules' | 'ships'

// Symbol to id, per table. Rows are only ever added, so ids never go stale.
const caches: Record<Catalogue, Map<string, number>> = { modules: new Map(), ships: new Map() }

/** At most this many symbols a message may add: new ones come with game updates, a few at a time. */
const MAX_NEW_SYMBOLS = 10

/**
 * The ids of these module or ship symbols, adding up to MAX_NEW_SYMBOLS not yet known (with
 * no name). A symbol it doesn't add is missing from the result. Call it outside the station's
 * transaction, as for commodities: an added row is committed before anything refers to it.
 */
async function symbolIds(table: Catalogue, symbols: readonly string[]): Promise<Map<string, number>> {
  const cache = caches[table]
  const missing = () => [...new Set(symbols)].filter((symbol) => !cache.has(symbol))
  if (missing().length > 0) {
    for (const row of await q().selectFrom(table).select(['id', 'symbol']).execute()) cache.set(row.symbol, row.id)
  }
  const unknown = missing().slice(0, MAX_NEW_SYMBOLS)
  if (unknown.length > 0) {
    await q()
      .insertInto(table)
      .values(unknown.map((symbol) => ({ symbol })))
      .onConflict((oc) => oc.column('symbol').doNothing())
      .execute()
    const rows = await q().selectFrom(table).select(['id', 'symbol']).where('symbol', 'in', unknown).execute()
    for (const row of rows) cache.set(row.symbol, row.id)
  }
  const ids = new Map<string, number>()
  for (const symbol of symbols) {
    const id = cache.get(symbol)
    if (id !== undefined) ids.set(symbol, id)
  }
  return ids
}

/** Forget the cached ids (tests that recreate the schema). */
function forgetSymbols(): void {
  caches.modules.clear()
  caches.ships.clear()
}

function snapshotValues(record: StationStockRecord) {
  return {
    market_id: record.market_id,
    updated_at: record.updated_at,
    controlling_minor_faction_id: record.controlling_minor_faction_id,
    owner_active_states: json(record.owner_active_states),
    owner_pending_states: json(record.owner_pending_states),
    system_security: record.system_security,
    system_government: record.system_government,
    system_population: record.system_population,
  }
}

/** Store a station's modules unless the stored ones are as new or newer. Returns whether it did. */
async function saveOutfitting(record: StationStockRecord): Promise<boolean> {
  const stored = await q()
    .insertInto('outfitting')
    .values({ ...snapshotValues(record), module_ids: record.ids })
    .onConflict((oc) =>
      oc
        .column('market_id')
        .doUpdateSet((eb) => ({
          updated_at: eb.ref('excluded.updated_at'),
          module_ids: eb.ref('excluded.module_ids'),
          controlling_minor_faction_id: eb.ref('excluded.controlling_minor_faction_id'),
          owner_active_states: eb.ref('excluded.owner_active_states'),
          owner_pending_states: eb.ref('excluded.owner_pending_states'),
          system_security: eb.ref('excluded.system_security'),
          system_government: eb.ref('excluded.system_government'),
          system_population: eb.ref('excluded.system_population'),
        }))
        .where('outfitting.updated_at', '<', (eb) => eb.ref('excluded.updated_at')),
    )
    .returning('market_id')
    .executeTakeFirst()
  return stored !== undefined
}

/** Store a station's ships unless the stored ones are as new or newer. Returns whether it did. */
async function saveShipyard(record: StationStockRecord): Promise<boolean> {
  const stored = await q()
    .insertInto('shipyards')
    .values({ ...snapshotValues(record), ship_ids: record.ids })
    .onConflict((oc) =>
      oc
        .column('market_id')
        .doUpdateSet((eb) => ({
          updated_at: eb.ref('excluded.updated_at'),
          ship_ids: eb.ref('excluded.ship_ids'),
          controlling_minor_faction_id: eb.ref('excluded.controlling_minor_faction_id'),
          owner_active_states: eb.ref('excluded.owner_active_states'),
          owner_pending_states: eb.ref('excluded.owner_pending_states'),
          system_security: eb.ref('excluded.system_security'),
          system_government: eb.ref('excluded.system_government'),
          system_population: eb.ref('excluded.system_population'),
        }))
        .where('shipyards.updated_at', '<', (eb) => eb.ref('excluded.updated_at')),
    )
    .returning('market_id')
    .executeTakeFirst()
  return stored !== undefined
}

/**
 * Delete up to `limit` outfitting or shipyard rows last seen before `cutoff`. Returns how many
 * it deleted, so a caller can repeat until none are left.
 */
async function deleteBefore(table: 'outfitting' | 'shipyards', cutoff: Date, limit: number): Promise<number> {
  const result = await q()
    .deleteFrom(table)
    .where('market_id', 'in', (eb) =>
      eb.selectFrom(table).select('market_id').where('updated_at', '<', cutoff).limit(limit),
    )
    .executeTakeFirst()
  return Number(result.numDeletedRows)
}

/** Run fn in a transaction (joined by every query here); retried when it loses an insert race. */
async function inTransaction<T>(fn: () => Promise<T>): Promise<T> {
  return runInTransaction(db, fn)
}

export const outfittingData = Object.freeze({
  inTransaction,
  stationSnapshot: marketData.marketSnapshot,
  symbolIds,
  forgetSymbols,
  saveOutfitting,
  saveShipyard,
  deleteBefore,
})

export type OutfittingData = typeof outfittingData
