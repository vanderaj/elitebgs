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

// The Markets page's state, kept in the URL: which commodity, which side, how to group the
// statistics and which markets to count. Pure functions, so the page stays thin.

import type { ChartTheme } from '@charts'
import type { LocationQuery, LocationQueryRaw } from 'vue-router'
import type { BlackMarket, BlackMarketQuery, MarketGroup, MarketListQuery, MarketStatsQuery } from '@/api/markets'

export const SIDES = ['demand', 'supply'] as const
export type Side = (typeof SIDES)[number]

/** What the page is for: selling or buying at markets, or selling on a black market. */
export const MODES = ['demand', 'supply', 'blackmarket'] as const
export type Mode = (typeof MODES)[number]

/** On a black market: cargo illegal at the station, or stolen (which any black market buys). */
export const CARGOES = ['illegal', 'stolen'] as const
export type Cargo = (typeof CARGOES)[number]

export const GROUP_BYS = ['none', 'security', 'government', 'economy', 'state', 'stationType', 'origin'] as const
export type GroupBy = (typeof GROUP_BYS)[number]

export const SECURITIES = ['low', 'medium', 'high', 'none'] as const
export type Security = (typeof SECURITIES)[number]

export const ORIGINS = ['colonised', 'original'] as const
export type Origin = (typeof ORIGINS)[number]

export const SORTS = ['price', 'distance', 'quantity', 'updated'] as const
/** How black markets can be listed: they have no prices or quantities. */
export const BLACK_MARKET_SORTS = ['distance', 'updated', 'arrival'] as const
export type Sort = (typeof SORTS)[number] | (typeof BLACK_MARKET_SORTS)[number]

export const DEFAULT_MAX_AGE = 7
export const DEFAULT_MAX_DISTANCE = 50
export const MAX_AGES = [1, 3, 7, 14, 30] as const

/** Everything the page asks the API for, as the URL holds it. */
export interface MarketView {
  /** the commodity's symbol */
  commodity: string | null
  side: Mode
  /** on a black market: what the cargo is */
  cargo: Cargo
  groupBy: GroupBy
  maxAge: number
  economy: string[]
  minStrength: number | null
  state: string[]
  government: string[]
  security: Security[]
  stationType: string[]
  origin: Origin | null
  minPopulation: number | null
  maxPopulation: number | null
  nearSystem: string | null
  maxDistance: number
  sort: Sort
}

export const GROUP_BY_LABELS: Record<GroupBy, string> = {
  none: 'All markets together',
  security: 'Security',
  government: 'Government',
  economy: 'Station economy',
  state: 'Owner state',
  stationType: 'Station type',
  origin: 'Colonised or original',
}

export const SIDE_LABELS: Record<Mode, string> = {
  demand: 'Sell it (stations buying)',
  supply: 'Buy it (stations selling)',
  blackmarket: 'Sell it on a black market',
}

export const CARGO_LABELS: Record<Cargo, string> = {
  illegal: 'Illegal at the station',
  stolen: 'Stolen (any black market)',
}

export const SORT_LABELS: Record<Sort, string> = {
  price: 'Best price',
  distance: 'Nearest',
  quantity: 'Largest quantity',
  updated: 'Most recently reported',
  arrival: 'Nearest the arrival star',
}

export const SECURITY_LABELS: Record<Security, string> = { high: 'High', medium: 'Medium', low: 'Low', none: 'None' }
export const ORIGIN_LABELS: Record<Origin, string> = { colonised: 'Colonised', original: 'Original' }

/**
 * The station types stations are stored with, as the filter offers them. Older journals call an
 * Ocellus starport `bernal`, so choosing Ocellus asks for both.
 */
export const STATION_TYPES = [
  'coriolis',
  'orbis',
  'ocellus',
  'dodec',
  'asteroidbase',
  'outpost',
  'crateroutpost',
  'craterport',
  'surfacestation',
  'onfootsettlement',
  'megaship',
] as const
const STATION_TYPE_ALIASES: Partial<Record<string, string[]>> = { ocellus: ['ocellus', 'bernal'] }

/** In-game values the filters leave out: they never describe a market. */
export const UNOFFERED: Partial<Record<'economy' | 'government' | 'state', readonly string[]>> = {
  economy: ['$economy_none;', '$economy_carrier;'],
  government: ['$government_none;', '$government_engineer;'],
  state: ['null'],
}

function one(value: LocationQuery[string] | undefined): string | undefined {
  const first = Array.isArray(value) ? value[0] : value
  return first ?? undefined
}

function many(value: LocationQuery[string] | undefined): string[] {
  const all = Array.isArray(value) ? value : value === null || value === undefined ? [] : [value]
  return [...new Set(all.filter((v): v is string => typeof v === 'string' && v.length > 0 && v.length <= 60))].slice(
    0,
    20,
  )
}

function oneOf<T extends string>(choices: readonly T[], value: string | undefined, fallback: T): T {
  return choices.find((c) => c === value) ?? fallback
}

function wholeNumber(value: string | undefined, min: number, max: number): number | null {
  if (value === undefined || !/^\d+(\.\d+)?$/.test(value)) return null
  const n = Number(value)
  return n >= min && n <= max ? n : null
}

/** The page's state from the URL; anything malformed falls back to its default. */
export function parseView(query: LocationQuery): MarketView {
  const commodity = one(query.commodity)
  const near = one(query.nearSystem)?.trim()
  return {
    commodity: commodity && /^[a-z0-9_]{1,64}$/.test(commodity) ? commodity : null,
    side: oneOf(MODES, one(query.side), 'demand'),
    cargo: oneOf(CARGOES, one(query.cargo), 'illegal'),
    groupBy: oneOf(GROUP_BYS, one(query.groupBy), 'security'),
    maxAge: wholeNumber(one(query.maxAge), 1, 30) ?? DEFAULT_MAX_AGE,
    economy: many(query.economy),
    minStrength: wholeNumber(one(query.minStrength), 0, 100),
    state: many(query.state),
    government: many(query.government),
    security: many(query.security).filter((s): s is Security => (SECURITIES as readonly string[]).includes(s)),
    stationType: many(query.stationType).filter((s) => (STATION_TYPES as readonly string[]).includes(s)),
    origin: ORIGINS.find((o) => o === one(query.origin)) ?? null,
    minPopulation: wholeNumber(one(query.minPopulation), 0, 1e11),
    maxPopulation: wholeNumber(one(query.maxPopulation), 0, 1e11),
    nearSystem: near && near.length <= 100 ? near : null,
    maxDistance: wholeNumber(one(query.maxDistance), 0, 500) ?? DEFAULT_MAX_DISTANCE,
    sort: oneOf([...SORTS, ...BLACK_MARKET_SORTS], one(query.sort), 'price'),
  }
}

/** The URL for a state, leaving out what is at its default so shared links stay short. */
export function viewQuery(view: MarketView): LocationQueryRaw {
  const query: LocationQueryRaw = {}
  if (view.commodity) query.commodity = view.commodity
  if (view.side !== 'demand') query.side = view.side
  if (view.side === 'blackmarket' && view.cargo !== 'illegal') query.cargo = view.cargo
  if (view.groupBy !== 'security') query.groupBy = view.groupBy
  if (view.maxAge !== DEFAULT_MAX_AGE) query.maxAge = String(view.maxAge)
  for (const key of ['economy', 'state', 'government', 'security', 'stationType'] as const) {
    if (view[key].length) query[key] = [...view[key]]
  }
  if (view.minStrength !== null && view.economy.length === 1) query.minStrength = String(view.minStrength)
  if (view.origin) query.origin = view.origin
  if (view.minPopulation !== null) query.minPopulation = String(view.minPopulation)
  if (view.maxPopulation !== null) query.maxPopulation = String(view.maxPopulation)
  if (view.nearSystem) {
    query.nearSystem = view.nearSystem
    if (view.maxDistance !== DEFAULT_MAX_DISTANCE) query.maxDistance = String(view.maxDistance)
  }
  if (view.side === 'blackmarket') {
    const sort = blackMarketSort(view)
    if (sort !== (view.nearSystem ? 'distance' : 'updated')) query.sort = sort
  } else {
    const sort = marketSort(view)
    if (sort !== 'price') query.sort = sort
  }
  return query
}

/** How markets are listed: as asked, unless it can't apply (nearest needs a system). */
export function marketSort(view: MarketView): (typeof SORTS)[number] {
  const sort = SORTS.find((s) => s === view.sort) ?? 'price'
  return sort === 'distance' && !view.nearSystem ? 'price' : sort
}

/** How black markets are listed: as asked if it applies, else nearest first near a system, else newest. */
export function blackMarketSort(view: MarketView): (typeof BLACK_MARKET_SORTS)[number] {
  const sort = BLACK_MARKET_SORTS.find((s) => s === view.sort)
  if (sort && (sort !== 'distance' || view.nearSystem)) return sort
  return view.nearSystem ? 'distance' : 'updated'
}

type Filters = Omit<MarketStatsQuery, 'commodity' | 'groupBy' | 'side'>

/** The filters both requests share, as the API takes them. */
function filters(view: MarketView): Filters {
  const query: Filters = { maxAge: view.maxAge }
  if (view.economy.length) query.economy = view.economy
  if (view.minStrength !== null && view.economy.length === 1) query.minStrength = view.minStrength
  if (view.state.length) query.state = view.state
  if (view.government.length) query.government = view.government
  if (view.security.length) query.security = view.security
  if (view.stationType.length) query.stationType = view.stationType.flatMap((t) => STATION_TYPE_ALIASES[t] ?? [t])
  if (view.origin) query.origin = view.origin
  if (view.minPopulation !== null) query.minPopulation = view.minPopulation
  if (view.maxPopulation !== null) query.maxPopulation = view.maxPopulation
  return query
}

/** The statistics request, or null until a commodity is chosen. */
export function statsQuery(view: MarketView): MarketStatsQuery | null {
  if (!view.commodity || view.side === 'blackmarket') return null
  return { commodity: view.commodity, side: view.side, groupBy: view.groupBy, ...filters(view) }
}

/** The station list request for a page, or null until a commodity is chosen. */
export function listQuery(view: MarketView, page: number, limit: 10 | 25 | 50): MarketListQuery | null {
  if (!view.commodity || view.side === 'blackmarket') return null
  const query: MarketListQuery = { commodity: view.commodity, side: view.side, ...filters(view), page, limit }
  if (view.nearSystem) {
    query.nearSystem = view.nearSystem
    query.maxDistance = view.maxDistance
  }
  query.sort = marketSort(view)
  return query
}

/**
 * The black market list request for a page, or null when the page isn't about black markets.
 * Cargo illegal at the station asks only for stations where the commodity is illegal.
 */
export function blackMarketQuery(view: MarketView, page: number, limit: 10 | 25 | 50): BlackMarketQuery | null {
  if (view.side !== 'blackmarket') return null
  const query: BlackMarketQuery = { ...filters(view), page, limit, sort: blackMarketSort(view) }
  if (view.commodity && view.cargo === 'illegal') query.illegal = view.commodity
  if (view.nearSystem) {
    query.nearSystem = view.nearSystem
    query.maxDistance = view.maxDistance
  }
  return query
}

type NameOf = (kind: 'economy' | 'government' | 'state' | 'station', value: string) => string

/** A statistics group's name, in words. */
export function groupLabel(groupBy: GroupBy, value: string, name: NameOf): string {
  switch (groupBy) {
    case 'none':
      return 'All markets'
    case 'security':
      return SECURITY_LABELS[value as Security] ?? value
    case 'origin':
      return ORIGIN_LABELS[value as Origin] ?? value
    case 'government':
      return name('government', value)
    case 'economy':
      return name('economy', value)
    case 'state':
      return name('state', value)
    case 'stationType':
      return name('station', value)
  }
}

/** A black market's illegal goods, by name, or a note that its market report didn't say. */
export function illegalList(station: Pick<BlackMarket, 'prohibited'>): string {
  if (!station.prohibited) return 'Not reported'
  if (station.prohibited.length === 0) return 'None'
  return station.prohibited
    .map((c) => c.name ?? c.symbol)
    .sort((a, b) => a.localeCompare(b))
    .join(', ')
}

const credits = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 })

// 3100 -> "3,100 Cr"
export function formatCredits(value: number): string {
  return `${credits.format(value)} Cr`
}

// 12.345 -> "12.35 ly"
export function formatLightYears(value: number): string {
  return `${value.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ly`
}

export interface LabelledGroup extends MarketGroup {
  label: string
}

/**
 * A horizontal box plot of each group's prices (lowest, quartiles, median, highest), first group
 * at the top. Groups where no market trades the commodity have no box.
 */
export function priceRangeOption(groups: LabelledGroup[], theme: ChartTheme, animation: boolean): object {
  const shown = groups.filter((g) => g.price)
  const color = theme.palette[0]
  return {
    animation,
    backgroundColor: theme.background,
    textStyle: { color: theme.text },
    grid: { left: 8, right: 24, top: 8, bottom: 40, containLabel: true },
    tooltip: {
      trigger: 'item',
      formatter: (p: { dataIndex: number }) => {
        const g = shown[p.dataIndex]
        if (!g?.price) return ''
        const q = g.price
        return [
          g.label,
          `Highest: ${formatCredits(q.max)}`,
          `Upper quartile: ${formatCredits(q.p75)}`,
          `Median: ${formatCredits(q.median)}`,
          `Lower quartile: ${formatCredits(q.p25)}`,
          `Lowest: ${formatCredits(q.min)}`,
          `${String(g.trading)} of ${String(g.markets)} markets trade it`,
        ].join('<br>')
      },
    },
    xAxis: {
      type: 'value',
      name: 'Credits a tonne',
      nameLocation: 'middle',
      nameGap: 28,
      scale: true,
      axisLabel: { color: theme.muted },
      nameTextStyle: { color: theme.muted },
      splitLine: { lineStyle: { color: theme.grid } },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: shown.map((g) => g.label),
      axisLabel: { color: theme.text },
      axisLine: { lineStyle: { color: theme.grid } },
    },
    series: [
      {
        type: 'boxplot',
        name: 'Price',
        data: shown.map((g) => {
          const q = g.price
          return q ? [q.min, q.p25, q.median, q.p75, q.max] : []
        }),
        itemStyle: { color: `${color}33`, borderColor: color, borderWidth: 2 },
        boxWidth: [8, 28],
      },
    ],
  }
}
