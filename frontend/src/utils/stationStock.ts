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

// What one station trades and sells, for its page: its market's rows, and its outfitting
// modules by category. Pure functions.

import type { StationMarket } from '@/api/markets'
import type { Module } from '@/api/outfitting'

/** One commodity of a station's market, as its table shows it. */
export interface MarketRow {
  symbol: string
  name: string
  category: string
  /** what the station asks, or null when it has none for sale */
  buyPrice: number | null
  stock: number
  /** what the station pays, or null when it doesn't buy it */
  sellPrice: number | null
  demand: number
  galacticAverage: number | null
}

/**
 * The market's commodities, in its order (by category, then name). A price shows only where the
 * station trades that side: it has stock to sell, or demand above 1 (the game lists a demand of
 * 1 for goods a station doesn't really want), as the Markets page counts them.
 */
export function marketRows(market: StationMarket): MarketRow[] {
  return market.commodities.map((c) => ({
    symbol: c.commodity.symbol,
    name: c.commodity.name ?? c.commodity.symbol,
    category: c.commodity.category ?? 'Other',
    buyPrice: c.stock > 0 && c.buy_price > 0 ? c.buy_price : null,
    stock: c.stock,
    sellPrice: c.demand > 1 && c.sell_price > 0 ? c.sell_price : null,
    demand: c.demand,
    galacticAverage: c.mean_price ?? null,
  }))
}

/** The goods illegal at the station, by name. */
export function illegalNames(market: StationMarket): string[] {
  return market.prohibited.map((c) => c.name ?? c.symbol).sort((a, b) => a.localeCompare(b, 'en'))
}

const CATEGORIES = [
  ['hardpoint', 'Hardpoints'],
  ['utility', 'Utility mounts'],
  ['standard', 'Core internals'],
  ['internal', 'Optional internals'],
] as const

/**
 * A module's category, or for one newer than EDCD's FDevIDs list (no category) the one its
 * symbol suggests: weapons are hpt_, optional internals int_, and armour *_armour_.
 */
function categoryOf(module: Module): string {
  if (module.category) return module.category
  if (module.symbol.startsWith('hpt_')) return 'hardpoint'
  if (module.symbol.startsWith('int_')) return 'internal'
  if (module.symbol.includes('_armour_')) return 'standard'
  return 'other'
}

export interface ModuleGroup {
  category: string
  label: string
  modules: Module[]
}

/**
 * The modules by category, in the order outfitting lists them (hardpoints, utility mounts,
 * core then optional internals, then any without a category), keeping their order within each.
 */
export function modulesByCategory(modules: readonly Module[]): ModuleGroup[] {
  const groups: ModuleGroup[] = CATEGORIES.map(([category, label]) => ({
    category,
    label,
    modules: modules.filter((m) => categoryOf(m) === category),
  }))
  const known = new Set<string>(CATEGORIES.map(([category]) => category))
  groups.push({
    category: 'other',
    label: 'Other',
    modules: modules.filter((m) => !known.has(categoryOf(m))),
  })
  return groups.filter((g) => g.modules.length > 0)
}
