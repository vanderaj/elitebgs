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
import { api, docsOf, type ExpansionTargets, type Faction, type Station, type System } from '@/api/client'

// The public API's systems, factions and stations by id. A single lookup answers null when there
// is no such record: an id that isn't a record id (24 hex digits) is answered 400, an unknown one with no docs.

export const fetchSystem = async (id: string, factionDetails = false): Promise<System | null> => {
  const { data, response } = await api.GET('/ebgs/v6/systems', { params: { query: { id: [id], factionDetails } } })
  if (response.status === 400) return null
  if (!data) throw new Error(`systems: ${response.status}`)
  return docsOf<System>(data)[0] ?? null
}

export const fetchFaction = async (id: string, systemDetails = false): Promise<Faction | null> => {
  const { data, response } = await api.GET('/ebgs/v6/factions', { params: { query: { id: [id], systemDetails } } })
  if (response.status === 400) return null
  if (!data) throw new Error(`factions: ${response.status}`)
  return docsOf<Faction>(data)[0] ?? null
}

export const fetchStation = async (id: string): Promise<Station | null> => {
  const { data, response } = await api.GET('/ebgs/v6/stations', { params: { query: { id: [id] } } })
  if (response.status === 400) return null
  if (!data) throw new Error(`stations: ${response.status}`)
  return docsOf<Station>(data)[0] ?? null
}

// Where the system's controlling faction could expand to; null when the system has no
// coordinates or no controlling faction (404)
export const fetchExpansionTargets = async (systemId: string): Promise<ExpansionTargets | null> => {
  const { data, response } = await api.GET('/ebgs/v6/expansion-targets', { params: { query: { systemId } } })
  if (response.status === 404) return null
  if (!data) throw new Error(`expansion targets: ${response.status}`)
  return data
}

// The API answers 10 records a page, so many ids are asked for 10 at a time
const PAGE_SIZE = 10

export const chunk = <T>(items: T[], size = PAGE_SIZE): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size))

export const fetchSystems = async (ids: string[]): Promise<System[]> => {
  const pages = await Promise.all(
    chunk(ids).map(async (part) => {
      const { data, response } = await api.GET('/ebgs/v6/systems', { params: { query: { id: part } } })
      if (!data) throw new Error(`systems: ${response.status}`)
      return docsOf<System>(data)
    }),
  )
  return pages.flat()
}

export const fetchFactions = async (ids: string[]): Promise<Faction[]> => {
  const pages = await Promise.all(
    chunk(ids).map(async (part) => {
      const { data, response } = await api.GET('/ebgs/v6/factions', { params: { query: { id: part } } })
      if (!data) throw new Error(`factions: ${response.status}`)
      return docsOf<Faction>(data)
    }),
  )
  return pages.flat()
}

// History for the charts: a system with its factions' history, or a faction with its history, over
// [timeMin, timeMax] (ms since the epoch)
export const fetchSystemHistory = async (
  id: string,
  timeMin: number,
  timeMax: number,
): Promise<SystemHistory | null> => {
  const { data, response } = await api.GET('/ebgs/v6/systems', {
    params: { query: { id: [id], factionDetails: true, factionHistory: true, timeMin, timeMax } },
  })
  if (!data) throw new Error(`systems: ${response.status}`)
  return docsOf<SystemHistory>(data)[0] ?? null
}

// A faction's history entries in a window, as the API types them (with each system's id)
export const fetchFactionHistoryEntries = async (
  id: string,
  timeMin: number,
  timeMax: number,
): Promise<NonNullable<Faction['history']>> => {
  const { data, response } = await api.GET('/ebgs/v6/factions', { params: { query: { id: [id], timeMin, timeMax } } })
  if (!data) throw new Error(`factions: ${response.status}`)
  return docsOf<Faction>(data)[0]?.history ?? []
}

export const fetchFactionHistory = async (
  id: string,
  timeMin: number,
  timeMax: number,
): Promise<FactionHistory | null> => {
  const { data, response } = await api.GET('/ebgs/v6/factions', { params: { query: { id: [id], timeMin, timeMax } } })
  if (!data) throw new Error(`factions: ${response.status}`)
  return docsOf<FactionHistory>(data)[0] ?? null
}
