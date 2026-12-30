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

// The Outfitting page's state, kept in the URL: modules or ships, which ones, how to group the
// availability and which stations to count; and the availability chart. Pure functions.

import type { ChartTheme } from '@charts'
import type { LocationQuery, LocationQueryRaw } from 'vue-router'
import type { OutfittingListQuery, OutfittingStatsQuery, StockGroup } from '@/api/outfitting'
import {
  DEFAULT_MAX_DISTANCE,
  filterParams,
  filtersQuery,
  GROUP_BYS,
  type GroupBy,
  many,
  one,
  oneOf,
  parseFilters,
  type StationFilters,
  wholeNumber,
} from './stationFilters'

export const KINDS = ['modules', 'ships'] as const
/** Outfitting (modules) or shipyards (ships). */
export type Kind = (typeof KINDS)[number]

export const STOCK_SORTS = ['distance', 'updated', 'arrival'] as const
export type StockSort = (typeof STOCK_SORTS)[number]

/** The most modules or ships to ask about at once, as the API allows. */
export const MAX_ITEMS = 10

/** Everything the page asks the API for, as the URL holds it. */
export interface StockView extends StationFilters {
  kind: Kind
  /** the symbols of the modules or ships, all of which a station must sell */
  items: string[]
  groupBy: GroupBy
  nearSystem: string | null
  maxDistance: number
  sort: StockSort
}

export const KIND_LABELS: Record<Kind, string> = { modules: 'Modules', ships: 'Ships' }

export const STOCK_GROUP_BY_LABELS: Record<GroupBy, string> = {
  none: 'All stations together',
  security: 'Security',
  government: 'Government',
  economy: 'Station economy',
  state: 'Owner state',
  stationType: 'Station type',
  origin: 'Colonised or original',
}

// The URL parameter that holds each kind's symbols, as the API names it
const ITEM_PARAM: Record<Kind, 'module' | 'ship'> = { modules: 'module', ships: 'ship' }

/** The page's state from the URL; anything malformed falls back to its default. */
export function parseStockView(query: LocationQuery): StockView {
  const kind = oneOf(KINDS, one(query.kind), 'modules')
  const near = one(query.nearSystem)?.trim()
  return {
    kind,
    items: many(query[ITEM_PARAM[kind]])
      .filter((symbol) => /^[a-z0-9_]{1,60}$/.test(symbol))
      .slice(0, MAX_ITEMS),
    groupBy: oneOf(GROUP_BYS, one(query.groupBy), 'security'),
    ...parseFilters(query),
    nearSystem: near && near.length <= 100 ? near : null,
    maxDistance: wholeNumber(one(query.maxDistance), 0, 500) ?? DEFAULT_MAX_DISTANCE,
    sort: oneOf(STOCK_SORTS, one(query.sort), 'distance'),
  }
}

/** How the stations are listed: as asked, unless nearest is asked without a system. */
export function stockSort(view: StockView): StockSort {
  if (view.sort === 'distance' && !view.nearSystem) return 'updated'
  return view.sort
}

/** The URL for a state, leaving out what is at its default so shared links stay short. */
export function stockViewQuery(view: StockView): LocationQueryRaw {
  const query: LocationQueryRaw = {}
  if (view.kind !== 'modules') query.kind = view.kind
  if (view.items.length) query[ITEM_PARAM[view.kind]] = [...view.items]
  if (view.groupBy !== 'security') query.groupBy = view.groupBy
  Object.assign(query, filtersQuery(view))
  if (view.nearSystem) {
    query.nearSystem = view.nearSystem
    if (view.maxDistance !== DEFAULT_MAX_DISTANCE) query.maxDistance = String(view.maxDistance)
  }
  if (view.sort !== 'distance' && (view.nearSystem || view.sort !== 'updated')) query.sort = view.sort
  return query
}

/** The statistics request (with the symbols under `items`), or null until something is chosen. */
export function stockStatsQuery(view: StockView): (Omit<OutfittingStatsQuery, 'module'> & { items: string[] }) | null {
  if (!view.items.length) return null
  return { items: view.items, groupBy: view.groupBy, ...filterParams(view) }
}

/** The station list request for a page (with the symbols under `items`), or null until something is chosen. */
export function stockListQuery(
  view: StockView,
  page: number,
  limit: 10 | 25 | 50,
): (Omit<OutfittingListQuery, 'module'> & { items: string[] }) | null {
  if (!view.items.length) return null
  const query: Omit<OutfittingListQuery, 'module'> & { items: string[] } = {
    items: view.items,
    ...filterParams(view),
    page,
    limit,
    sort: stockSort(view),
  }
  if (view.nearSystem) {
    query.nearSystem = view.nearSystem
    query.maxDistance = view.maxDistance
  }
  return query
}

// 0.4567 -> "46%"
export function formatShare(selling: number, stations: number): string {
  return stations ? `${String(Math.round((100 * selling) / stations))}%` : ''
}

export interface LabelledStockGroup extends StockGroup {
  label: string
}

/**
 * A horizontal bar for each group: the share of its stations that sell everything chosen, first
 * group at the top. Groups with no station are left out.
 */
export function availabilityOption(groups: LabelledStockGroup[], theme: ChartTheme, animation: boolean): object {
  const shown = groups.filter((g) => g.stations > 0)
  const color = theme.palette[0]
  return {
    animation,
    backgroundColor: theme.background,
    textStyle: { color: theme.text },
    grid: { left: 8, right: 48, top: 8, bottom: 40, containLabel: true },
    tooltip: {
      trigger: 'item',
      formatter: (p: { dataIndex: number }) => {
        const g = shown[p.dataIndex]
        if (!g) return ''
        return `${g.label}<br>${String(g.selling)} of ${String(g.stations)} stations sell it (${formatShare(g.selling, g.stations)})`
      },
    },
    xAxis: {
      type: 'value',
      name: 'Stations selling it (%)',
      nameLocation: 'middle',
      nameGap: 28,
      min: 0,
      max: 100,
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
        type: 'bar',
        name: 'Stations selling it',
        data: shown.map((g) => Math.round((1000 * g.selling) / g.stations) / 10),
        itemStyle: { color, borderRadius: [0, 4, 4, 0] },
        barMaxWidth: 24,
        label: { show: true, position: 'right', color: theme.text, formatter: '{c}%' },
      },
    ],
  }
}
