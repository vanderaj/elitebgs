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

// Influence history as tables, tick by tick: what the history charts show, for reading rather
// than looking. The game updates influence once a day, at the tick, so a value recorded at any
// time between two ticks is the value for the first of them.

import type { FactionHistory, StateEntry, SystemHistory } from './types.ts'

// The time between one tick and the next (or the end of the window). tick is null for the time
// before the first tick known.
export interface TickSpan {
  tick: number | null
  start: number
  end: number
}

// The spans covering a window, oldest first. ticks are tick times in ms, in any order; the first
// span starts at the last tick before the window, so pass ticks from a little before it.
export function tickSpans(ticks: number[], timeMin: number, timeMax: number): TickSpan[] {
  const sorted = [...new Set(ticks)].sort((a, b) => a - b)
  const before = sorted.filter((t) => t <= timeMin).at(-1)
  const inside = sorted.filter((t) => t > timeMin && t <= timeMax)
  const starts: (number | null)[] = [before ?? null, ...inside]
  return starts.map((tick, i) => ({
    tick,
    start: i === 0 ? timeMin : (tick ?? timeMin),
    end: inside[i] ?? timeMax,
  }))
}

function percent(influence: number) {
  return Number.parseFloat((influence * 100).toFixed(2))
}

function change(now: number, before: number | undefined): number | null {
  return before === undefined ? null : Number.parseFloat((now - before).toFixed(2))
}

function byTime<T extends { updated_at: string }>(records: T[]) {
  return [...records].sort((a, b) => Date.parse(a.updated_at) - Date.parse(b.updated_at))
}

// A faction's influence at a tick in a system's table: its value (with the change from the last
// tick the system was visited), absent (not in the system), or unknown (in the system, but its
// influence has not changed in the window, so the window holds no value for it)
export type TickCell = { influence: number; change: number | null } | 'absent' | 'unknown'

export interface SystemTickRow {
  tick: number | null
  // Whether any update of the system arrived between this tick and the next. Influence only
  // changes at the tick, so a tick without one has no reading, not a reading of no change.
  visited: boolean
  // By faction name; empty when not visited
  cells: Record<string, TickCell>
}

export interface SystemTickTable {
  // Highest latest influence first
  factions: string[]
  // Newest first
  rows: SystemTickRow[]
}

// One row per tick, one column per faction. Needs the system fetched with factionHistory.
export function systemTickTable(system: SystemHistory, spans: TickSpan[]): SystemTickTable {
  const records = byTime(system.faction_history ?? [])
  const updates = byTime(system.history ?? [])
  const factions = [...new Set(records.map((r) => r.faction_name))]
  const visits = [...updates.map((u) => Date.parse(u.updated_at)), ...records.map((r) => Date.parse(r.updated_at))]
  const last: Record<string, number | undefined> = {}
  const rows = spans.map((span): SystemTickRow => {
    const visited = visits.some((t) => t >= span.start && t < span.end)
    if (!visited) return { tick: span.tick, visited, cells: {} }
    // Who was present: the system's last update before the next tick, if the window has one
    const update = updates.filter((u) => Date.parse(u.updated_at) < span.end).at(-1)
    const present = update?.factions ? new Set(update.factions.map((f) => f.name_lower)) : undefined
    const cells: Record<string, TickCell> = {}
    for (const faction of factions) {
      const record = records.filter((r) => r.faction_name === faction && Date.parse(r.updated_at) < span.end).at(-1)
      const gone = record?.left === true || (present !== undefined && !present.has(faction.toLowerCase()))
      if (gone) {
        cells[faction] = 'absent'
        last[faction] = undefined
      } else if (!record) {
        cells[faction] = 'unknown'
      } else {
        const influence = percent(record.influence)
        cells[faction] = { influence, change: change(influence, last[faction]) }
        last[faction] = influence
      }
    }
    return { tick: span.tick, visited, cells }
  })
  const latest = (faction: string) => {
    for (const row of [...rows].reverse()) {
      const cell = row.cells[faction]
      if (typeof cell === 'object') return cell.influence
    }
    return -1
  }
  factions.sort((a, b) => latest(b) - latest(a) || a.localeCompare(b))
  return { factions, rows: [...rows].reverse() }
}

export interface FactionTick {
  tick: number | null
  // null: the faction left the system at this tick
  influence: number | null
  change: number | null
  state: string
}

export interface FactionSystemSummary {
  system: string
  start: number | null
  lowest: number | null
  highest: number | null
  latest: number | null
  // Latest minus start, when both are known and there is more than one value
  change: number | null
  // Ticks with a record: the faction's history only records changes, so this counts the ticks at
  // which its influence or states changed, or it arrived or left
  ticks: number
  // Newest first
  series: FactionTick[]
}

// One summary per system the faction has a record in, with its tick by tick series
export function factionTickSummary(faction: FactionHistory, spans: TickSpan[]): FactionSystemSummary[] {
  const records = byTime(faction.history ?? [])
  const systems = [...new Set(records.map((r) => r.system))]
  return systems.map((system) => {
    const own = records.filter((r) => r.system === system)
    // A record from before the window (the API's carryForward) is the value at its start
    const windowStart = spans[0]?.start
    const carriedRecord =
      windowStart === undefined ? undefined : own.filter((r) => Date.parse(r.updated_at) < windowStart).at(-1)
    const carried = carriedRecord && !carriedRecord.left ? percent(carriedRecord.influence) : undefined
    const series: FactionTick[] = []
    let before: number | undefined = carried
    for (const span of spans) {
      const record = own
        .filter((r) => Date.parse(r.updated_at) >= span.start && Date.parse(r.updated_at) < span.end)
        .at(-1)
      if (!record) continue
      if (record.left) {
        series.push({ tick: span.tick, influence: null, change: null, state: record.state })
        before = undefined
        continue
      }
      const influence = percent(record.influence)
      series.push({ tick: span.tick, influence, change: change(influence, before), state: record.state })
      before = influence
    }
    const values = [
      ...(carried === undefined ? [] : [carried]),
      ...series.flatMap((s) => (s.influence === null ? [] : [s.influence])),
    ]
    const start = values[0] ?? null
    const latest = series.length ? (series.at(-1)?.influence ?? null) : (carried ?? null)
    return {
      system,
      start,
      lowest: values.length ? Math.min(...values) : null,
      highest: values.length ? Math.max(...values) : null,
      latest,
      change:
        start !== null && latest !== null && values.length > 1 ? Number.parseFloat((latest - start).toFixed(2)) : null,
      ticks: series.length,
      series: [...series].reverse(),
    }
  })
}

// A spreadsheet that reads a cell starting with one of these may run it as a formula; names come
// from players, so such a cell gets a leading apostrophe
const FORMULA = /^[=+\-@\t\r]/

function csvCell(value: string | number | null): string {
  if (value === null) return ''
  const text = String(value)
  const safe = typeof value === 'string' && FORMULA.test(text) ? `'${text}` : text
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

interface CsvRecord {
  updated_at: string
  influence: number
  state: string
  left?: boolean
  active_states?: StateEntry[]
  pending_states?: StateEntry[]
  recovering_states?: StateEntry[]
}

// Every change in the window as CSV, oldest first: one line per history record, with the change
// in influence from the previous record of the same faction (in a system) or system (for a
// faction). label gives a state's display name.
export function historyCsv(
  records: { row: string; record: CsvRecord }[],
  { rowTitle, label }: { rowTitle: string; label: (state: string) => string },
): string {
  const states = (list?: StateEntry[]) => (list ?? []).map((s) => label(s.state)).join('; ')
  const previous = new Map<string, number>()
  const lines = [...records]
    .sort((a, b) => Date.parse(a.record.updated_at) - Date.parse(b.record.updated_at))
    .map(({ row, record }) => {
      const influence = record.left ? null : percent(record.influence)
      const before = previous.get(row)
      if (influence === null) previous.delete(row)
      else previous.set(row, influence)
      return [
        record.updated_at,
        row,
        influence,
        influence === null ? null : change(influence, before),
        record.left ? '' : label(record.state),
        states(record.active_states),
        states(record.pending_states),
        states(record.recovering_states),
        record.left ? 'yes' : '',
      ]
        .map(csvCell)
        .join(',')
    })
  const header = [
    'Time (UTC)',
    rowTitle,
    'Influence (%)',
    'Change (points)',
    'State',
    'Active states',
    'Pending states',
    'Recovering states',
    'Left',
  ]
  return [header.map(csvCell).join(','), ...lines].join('\r\n') + '\r\n'
}

// The records of a system's or faction's history, each with its row (faction or system name)
export function systemCsvRecords(system: SystemHistory) {
  return (system.faction_history ?? []).map((record) => ({ row: record.faction_name, record }))
}

export function factionCsvRecords(faction: FactionHistory) {
  return (faction.history ?? []).map((record) => ({ row: record.system, record }))
}
