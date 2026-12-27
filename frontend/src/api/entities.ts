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

import type { FactionHistory, SystemHistory } from '@charts'
import {
  api,
  docsOf,
  type BoomAcquisitions,
  type BoomReinforcements,
  type ExpansionTargets,
  type Faction,
  type Power,
  type Station,
  type System,
} from '@/api/client'

/** Every fetcher takes an optional signal, so a view can abort a request a newer one overtakes */
export interface RequestOptions {
  signal?: AbortSignal
}

/** A history window, [timeMin, timeMax] in ms since the epoch */
export interface HistoryWindow extends RequestOptions {
  timeMin: number
  timeMax: number
}

// The public API's systems, factions and stations by id. A single lookup answers null when there
// is no such record: an id that isn't a record id (24 hex digits) is answered 400, an unknown one with no docs.

export async function fetchSystem(
  id: string,
  { factionDetails = false, signal }: RequestOptions & { factionDetails?: boolean } = {},
): Promise<System | null> {
  const { data, response } = await api.GET('/ebgs/v6/systems', {
    params: { query: { id: [id], factionDetails } },
    signal: signal ?? null,
  })
  if (response.status === 400) return null
  if (!data) throw new Error(`systems: ${response.status}`)
  return docsOf<System>(data)[0] ?? null
}

export async function fetchFaction(
  id: string,
  { systemDetails = false, signal }: RequestOptions & { systemDetails?: boolean } = {},
): Promise<Faction | null> {
  const { data, response } = await api.GET('/ebgs/v6/factions', {
    params: { query: { id: [id], systemDetails } },
    signal: signal ?? null,
  })
  if (response.status === 400) return null
  if (!data) throw new Error(`factions: ${response.status}`)
  return docsOf<Faction>(data)[0] ?? null
}

export async function fetchStation(id: string, { signal }: RequestOptions = {}): Promise<Station | null> {
  const { data, response } = await api.GET('/ebgs/v6/stations', {
    params: { query: { id: [id] } },
    signal: signal ?? null,
  })
  if (response.status === 400) return null
  if (!data) throw new Error(`stations: ${response.status}`)
  return docsOf<Station>(data)[0] ?? null
}

// Where the system's controlling faction could expand to; null when the system has no
// coordinates or no controlling faction (404)
export async function fetchExpansionTargets(
  systemId: string,
  { signal }: RequestOptions = {},
): Promise<ExpansionTargets | null> {
  const { data, response } = await api.GET('/ebgs/v6/expansion-targets', {
    params: { query: { systemId } },
    signal: signal ?? null,
  })
  if (response.status === 404) return null
  if (!data) throw new Error(`expansion targets: ${response.status}`)
  return data
}

// Unoccupied systems in a Boom that the power could acquire
export async function fetchBoomAcquisitions(power: Power, { signal }: RequestOptions = {}): Promise<BoomAcquisitions> {
  const { data, response } = await api.GET('/ebgs/v6/powerplay/boom-acquisitions', {
    params: { query: { power } },
    signal: signal ?? null,
  })
  if (!data) throw new Error(`boom acquisitions: ${response.status}`)
  return data
}

// The power's own systems in a Boom, which are easy to reinforce
export async function fetchBoomReinforcements(
  power: Power,
  { signal }: RequestOptions = {},
): Promise<BoomReinforcements> {
  const { data, response } = await api.GET('/ebgs/v6/powerplay/boom-reinforcements', {
    params: { query: { power } },
    signal: signal ?? null,
  })
  if (!data) throw new Error(`boom reinforcements: ${response.status}`)
  return data
}

// The API answers 10 records a page, so many ids are asked for 10 at a time
const PAGE_SIZE = 10

export function chunk<T>(items: T[], size = PAGE_SIZE): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size))
}

export async function fetchSystems(ids: string[], { signal }: RequestOptions = {}): Promise<System[]> {
  const pages = await Promise.all(
    chunk(ids).map(async (part) => {
      const { data, response } = await api.GET('/ebgs/v6/systems', {
        params: { query: { id: part } },
        signal: signal ?? null,
      })
      if (!data) throw new Error(`systems: ${response.status}`)
      return docsOf<System>(data)
    }),
  )
  return pages.flat()
}

export async function fetchFactions(ids: string[], { signal }: RequestOptions = {}): Promise<Faction[]> {
  const pages = await Promise.all(
    chunk(ids).map(async (part) => {
      const { data, response } = await api.GET('/ebgs/v6/factions', {
        params: { query: { id: part } },
        signal: signal ?? null,
      })
      if (!data) throw new Error(`factions: ${response.status}`)
      return docsOf<Faction>(data)
    }),
  )
  return pages.flat()
}

export async function fetchStations(ids: string[], { signal }: RequestOptions = {}): Promise<Station[]> {
  const pages = await Promise.all(
    chunk(ids).map(async (part) => {
      const { data, response } = await api.GET('/ebgs/v6/stations', {
        params: { query: { id: part } },
        signal: signal ?? null,
      })
      if (!data) throw new Error(`stations: ${response.status}`)
      return docsOf<Station>(data)
    }),
  )
  return pages.flat()
}

// History for the charts: a system with its factions' history, or a faction with its history
export async function fetchSystemHistory(
  id: string,
  { timeMin, timeMax, signal }: HistoryWindow,
): Promise<SystemHistory | null> {
  const { data, response } = await api.GET('/ebgs/v6/systems', {
    // carryForward: each line starts at the window's start with the value recorded before it
    params: { query: { id: [id], factionDetails: true, factionHistory: true, timeMin, timeMax, carryForward: true } },
    signal: signal ?? null,
  })
  if (!data) throw new Error(`systems: ${response.status}`)
  return docsOf<SystemHistory>(data)[0] ?? null
}

// A faction's history entries in a window, as the API types them (with each system's id)
export async function fetchFactionHistoryEntries(
  id: string,
  { timeMin, timeMax, signal }: HistoryWindow,
): Promise<NonNullable<Faction['history']>> {
  const { data, response } = await api.GET('/ebgs/v6/factions', {
    params: { query: { id: [id], timeMin, timeMax } },
    signal: signal ?? null,
  })
  if (!data) throw new Error(`factions: ${response.status}`)
  return docsOf<Faction>(data)[0]?.history ?? []
}

export async function fetchFactionHistory(
  id: string,
  { timeMin, timeMax, signal }: HistoryWindow,
): Promise<FactionHistory | null> {
  const { data, response } = await api.GET('/ebgs/v6/factions', {
    params: { query: { id: [id], timeMin, timeMax, carryForward: true } },
    signal: signal ?? null,
  })
  if (!data) throw new Error(`factions: ${response.status}`)
  return docsOf<FactionHistory>(data)[0] ?? null
}

// The times of the ticks in a window, in ms
export async function fetchTickTimes({ timeMin, timeMax, signal }: HistoryWindow): Promise<number[]> {
  const { data, response } = await api.GET('/ebgs/v6/ticks', {
    params: { query: { timeMin, timeMax } },
    signal: signal ?? null,
  })
  if (!data) throw new Error(`ticks: ${response.status}`)
  return data.map((tick) => Date.parse(tick.time))
}

// A system with its factions' current records and their history in a window (for the home
// page's summary of the last tick: the window is the time before the tick)
export async function fetchSystemWithFactionHistory(
  id: string,
  { timeMin, timeMax, signal }: HistoryWindow,
): Promise<System | null> {
  const { data, response } = await api.GET('/ebgs/v6/systems', {
    params: { query: { id: [id], factionDetails: true, factionHistory: true, timeMin, timeMax } },
    signal: signal ?? null,
  })
  if (!data) throw new Error(`systems: ${response.status}`)
  return docsOf<System>(data)[0] ?? null
}
