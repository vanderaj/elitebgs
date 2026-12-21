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

// Chart data from history records: what each chart shows, independent of how it is drawn. The
// rules follow the charts of the old site, so the new charts show the same data.

import type { FactionHistory, StateKind, StateSets, SystemHistory, Tick } from './types.ts'

// A line: [time in ms, influence in percent] points; null where the line has a gap
export interface Line {
  name: string
  points: [number, number | null][]
}

// A period during which a row (a faction or system) had a value (a state or happiness level).
// lane separates periods that overlap in the same row (several states at once).
export interface Period {
  row: string
  value: string
  start: number
  end: number
  lane: number
}

export interface Timeline {
  rows: string[]
  // Lanes per row: the most periods a row has at the same time
  lanes: Record<string, number>
  periods: Period[]
}

function byTime<T extends { updated_at: string }>(records: T[]) {
  return [...records].sort((a, b) => Date.parse(a.updated_at) - Date.parse(b.updated_at))
}

function percent(influence: number) {
  return Number.parseFloat((influence * 100).toFixed(2))
}

function uniqueInOrder(values: string[]) {
  return [...new Set(values)]
}

// One line per faction in the system. A faction's line has a gap at a system update that did not
// list it (it had left). A faction only gets a history record when its data changes, so while it
// is still present its line runs on at its last influence to its latest update.
// Needs the system fetched with factionDetails.
export function systemInfluence(system: SystemHistory): Line[] {
  const records = byTime(system.faction_history ?? [])
  const present = new Map((system.history ?? []).map((h) => [h.updated_at, h.factions ?? []]))
  return uniqueInOrder(records.map((r) => r.faction_name)).map((faction) => {
    const points: Line['points'] = []
    let last: (typeof records)[number] | undefined
    for (const record of records) {
      if (record.faction_name === faction && record.left) {
        points.push([Date.parse(record.updated_at), null])
        last = undefined
      } else if (record.faction_name === faction) {
        points.push([Date.parse(record.updated_at), percent(record.influence)])
        last = record
      } else {
        const factions = present.get(record.updated_at)
        if (factions && !factions.some((f) => f.name_lower === faction.toLowerCase())) {
          points.push([Date.parse(record.updated_at), null])
        }
      }
    }
    const updated = system.factions?.find((f) => f.name === faction)?.faction_details?.faction_presence?.updated_at
    if (updated && last) points.push([Date.parse(updated), percent(last.influence)])
    return { name: faction, points }
  })
}

// One line per system the faction has been in, with a gap from each entry that says it left
export function factionInfluence(faction: FactionHistory): Line[] {
  const records = byTime(faction.history ?? [])
  return uniqueInOrder(records.map((r) => r.system)).map((system) => {
    const points: Line['points'] = []
    let last: (typeof records)[number] | undefined
    for (const record of records.filter((r) => r.system === system)) {
      if (record.left) {
        points.push([Date.parse(record.updated_at), null])
        last = undefined
      } else {
        points.push([Date.parse(record.updated_at), percent(record.influence)])
        last = record
      }
    }
    const presence = faction.faction_presence?.find((p) => p.system_name === system)
    if (presence && last) points.push([Date.parse(presence.updated_at), percent(last.influence)])
    return { name: system, points }
  })
}

interface Sample {
  row: string
  time: number
  values: string[]
}

// Turns samples into periods: a value starts when a row's sample first has it and ends at the
// first later sample without it. A value still held at the last sample lasts until `end` (now,
// or the end of the window asked for). Each starting value takes the lowest lane free in its row.
export function toTimeline(samples: Sample[], end: number): Timeline {
  const rows = uniqueInOrder(samples.map((s) => s.row))
  const lanes: Record<string, number> = {}
  const periods: Period[] = []
  for (const row of rows) {
    const open = new Map<string, { start: number; lane: number }>()
    let width = 1
    for (const sample of samples.filter((s) => s.row === row)) {
      for (const [value, period] of open) {
        if (!sample.values.includes(value)) {
          periods.push({ row, value, start: period.start, end: sample.time, lane: period.lane })
          open.delete(value)
        }
      }
      for (const value of sample.values) {
        if (open.has(value)) continue
        const used = new Set([...open.values()].map((p) => p.lane))
        let lane = 0
        while (used.has(lane)) lane++
        open.set(value, { start: sample.time, lane })
        width = Math.max(width, lane + 1)
      }
    }
    for (const [value, period] of open) periods.push({ row, value, start: period.start, end, lane: period.lane })
    lanes[row] = width
  }
  periods.sort((a, b) => a.start - b.start || a.row.localeCompare(b.row) || a.lane - b.lane)
  return { rows, lanes, periods }
}

function statesOf(record: StateSets, kind: StateKind) {
  const states = (record[`${kind}_states`] ?? []).map((s) => s.state)
  // No state at all is shown as a period of None, as on the old site
  return states.length ? states : ['none']
}

type Record_ = StateSets & { updated_at: string; state: string; happiness?: string; left?: boolean }

function samplesOf<T extends Record_>(records: T[], rowOf: (r: T) => string, valuesOf: (r: T) => string[]) {
  return byTime(records).map((r) => ({ row: rowOf(r), time: Date.parse(r.updated_at), values: valuesOf(r) }))
}

export type TimelineKind = 'state' | 'happiness' | StateKind

function valuesFor(kind: TimelineKind) {
  return (record: Record_): string[] => {
    // Leaving ends every period in the row and starts none
    if (record.left) return []
    if (kind === 'state') return [record.state]
    if (kind === 'happiness') return record.happiness ? [record.happiness] : []
    return statesOf(record, kind)
  }
}

// Rows are factions
export function systemTimeline(system: SystemHistory, kind: TimelineKind, end: number): Timeline {
  return toTimeline(
    samplesOf(system.faction_history ?? [], (r) => r.faction_name, valuesFor(kind)),
    end,
  )
}

// Rows are systems
export function factionTimeline(faction: FactionHistory, kind: TimelineKind, end: number): Timeline {
  return toTimeline(
    samplesOf(faction.history ?? [], (r) => r.system, valuesFor(kind)),
    end,
  )
}

const DAY = 24 * 60 * 60 * 1000

// [tick time, time of day in ms since midnight UTC], oldest first
export function tickPoints(ticks: Tick[]): [number, number][] {
  return ticks
    .map((t) => Date.parse(t.time))
    .sort((a, b) => a - b)
    .map((time) => [time, ((time % DAY) + DAY) % DAY])
}

// Keeps the records of the `max` rows (systems or factions) with the highest latest influence: a
// faction in 1,000+ systems would otherwise get a line or row for each. A row whose latest record
// says it left ranks as 0.
export function topSeries<T extends { updated_at: string; influence: number; left?: boolean }>(
  records: T[],
  keyOf: (record: T) => string,
  max: number,
): { records: T[]; total: number; shown: number } {
  const latest = new Map<string, number>()
  for (const record of byTime(records)) latest.set(keyOf(record), record.left ? 0 : record.influence)
  const total = latest.size
  if (total <= max) return { records, total, shown: total }
  const keep = new Set(
    [...latest]
      .sort((a, b) => b[1] - a[1])
      .slice(0, max)
      .map(([key]) => key),
  )
  return { records: records.filter((r) => keep.has(keyOf(r))), total, shown: max }
}
