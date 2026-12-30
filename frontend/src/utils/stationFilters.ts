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

// What the Markets and Outfitting pages share: the filters on a station's situation when its
// market, outfitting or shipyard was reported, how the URL holds them and how the API takes
// them, and how statistics are grouped. Pure functions.

import type { LocationQuery, LocationQueryRaw } from 'vue-router'

export const GROUP_BYS = ['none', 'security', 'government', 'economy', 'state', 'stationType', 'origin'] as const
export type GroupBy = (typeof GROUP_BYS)[number]

/** Least policed first, as the API groups them. */
export const SECURITIES = ['low', 'medium', 'high', 'none'] as const
export type Security = (typeof SECURITIES)[number]

export const ORIGINS = ['colonised', 'original'] as const
export type Origin = (typeof ORIGINS)[number]

export const DEFAULT_MAX_AGE = 7
export const DEFAULT_MAX_DISTANCE = 50
export const MAX_AGES = [1, 3, 7, 14, 30] as const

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

/** In-game values the filters leave out: they never describe a station's market or outfitting. */
export const UNOFFERED: Partial<Record<'economy' | 'government' | 'state', readonly string[]>> = {
  economy: ['$economy_none;', '$economy_carrier;'],
  government: ['$government_none;', '$government_engineer;'],
  state: ['null'],
}

/** Which stations to count: every filter must match, and a list matches any of its values. */
export interface StationFilters {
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
}

/** No filter in use. */
export const NO_FILTERS: StationFilters = {
  maxAge: DEFAULT_MAX_AGE,
  economy: [],
  minStrength: null,
  state: [],
  government: [],
  security: [],
  stationType: [],
  origin: null,
  minPopulation: null,
  maxPopulation: null,
}

export function one(value: LocationQuery[string] | undefined): string | undefined {
  const first = Array.isArray(value) ? value[0] : value
  return first ?? undefined
}

export function many(value: LocationQuery[string] | undefined): string[] {
  const all = Array.isArray(value) ? value : value === null || value === undefined ? [] : [value]
  return [...new Set(all.filter((v): v is string => typeof v === 'string' && v.length > 0 && v.length <= 60))].slice(
    0,
    20,
  )
}

export function oneOf<T extends string>(choices: readonly T[], value: string | undefined, fallback: T): T {
  return choices.find((c) => c === value) ?? fallback
}

export function wholeNumber(value: string | undefined, min: number, max: number): number | null {
  if (value === undefined || !/^\d+(\.\d+)?$/.test(value)) return null
  const n = Number(value)
  return n >= min && n <= max ? n : null
}

/** The filters from the URL; anything malformed falls back to no filter. */
export function parseFilters(query: LocationQuery): StationFilters {
  return {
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
  }
}

/** The filters in use, as URL parameters (none for a filter at its default). */
export function filtersQuery(filters: StationFilters): LocationQueryRaw {
  const query: LocationQueryRaw = {}
  if (filters.maxAge !== DEFAULT_MAX_AGE) query.maxAge = String(filters.maxAge)
  for (const key of ['economy', 'state', 'government', 'security', 'stationType'] as const) {
    if (filters[key].length) query[key] = [...filters[key]]
  }
  if (filters.minStrength !== null && filters.economy.length === 1) query.minStrength = String(filters.minStrength)
  if (filters.origin) query.origin = filters.origin
  if (filters.minPopulation !== null) query.minPopulation = String(filters.minPopulation)
  if (filters.maxPopulation !== null) query.maxPopulation = String(filters.maxPopulation)
  return query
}

/** The filters as the API takes them. */
export interface FilterParams {
  maxAge: number
  economy?: string[]
  minStrength?: number
  state?: string[]
  government?: string[]
  security?: Security[]
  stationType?: string[]
  origin?: Origin
  minPopulation?: number
  maxPopulation?: number
}

export function filterParams(filters: StationFilters): FilterParams {
  const query: FilterParams = { maxAge: filters.maxAge }
  if (filters.economy.length) query.economy = filters.economy
  if (filters.minStrength !== null && filters.economy.length === 1) query.minStrength = filters.minStrength
  if (filters.state.length) query.state = filters.state
  if (filters.government.length) query.government = filters.government
  if (filters.security.length) query.security = filters.security
  if (filters.stationType.length) {
    query.stationType = filters.stationType.flatMap((t) => STATION_TYPE_ALIASES[t] ?? [t])
  }
  if (filters.origin) query.origin = filters.origin
  if (filters.minPopulation !== null) query.minPopulation = filters.minPopulation
  if (filters.maxPopulation !== null) query.maxPopulation = filters.maxPopulation
  return query
}

/** How many filters are in use, for the panel's title. */
export function activeFilterCount(filters: StationFilters): number {
  const lists = [filters.economy, filters.state, filters.government, filters.security, filters.stationType]
  return (
    lists.filter((list) => list.length).length +
    [
      filters.minStrength !== null && filters.economy.length === 1,
      filters.origin,
      filters.minPopulation !== null,
      filters.maxPopulation !== null,
      filters.maxAge !== DEFAULT_MAX_AGE,
    ].filter(Boolean).length
  )
}

type NameOf = (kind: 'economy' | 'government' | 'state' | 'station', value: string) => string

/** A statistics group's name, in words; `all` names the one group of `none`. */
export function groupLabel(groupBy: GroupBy, value: string, name: NameOf, all = 'All markets'): string {
  switch (groupBy) {
    case 'none':
      return all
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

// 12.345 -> "12.35 ly"
export function formatLightYears(value: number): string {
  return `${value.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ly`
}

// 412.4 -> "412 ls"
export function formatLightSeconds(value: number): string {
  return `${Math.round(value).toLocaleString('en-GB')} ls`
}
