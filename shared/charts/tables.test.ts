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

import { describe, expect, it } from 'vitest'
import { influenceOption } from './options.ts'
import {
  factionCsvRecords,
  factionTickSummary,
  historyCsv,
  systemCsvRecords,
  systemTickTable,
  tickSpans,
} from './tables.ts'
import type { FactionHistory, SystemHistory } from './types.ts'

const DAY = 24 * 60 * 60 * 1000
const BASE = Date.parse('2026-12-01T00:00:00Z')
// Day d at hour h, in ms and as the API's ISO string
function t(day: number, hour = 0) {
  return BASE + day * DAY + hour * 60 * 60 * 1000
}
function iso(day: number, hour = 0) {
  return new Date(t(day, hour)).toISOString()
}

// Ticks at 14:00 on days 0 to 4
const TICKS = [0, 1, 2, 3, 4].map((d) => t(d, 14))

describe('tickSpans', () => {
  it('starts at the last tick before the window and ends each span at the next tick', () => {
    expect(tickSpans(TICKS, t(1, 0), t(3, 20))).toEqual([
      { tick: t(0, 14), start: t(1, 0), end: t(1, 14) },
      { tick: t(1, 14), start: t(1, 14), end: t(2, 14) },
      { tick: t(2, 14), start: t(2, 14), end: t(3, 14) },
      { tick: t(3, 14), start: t(3, 14), end: t(3, 20) },
    ])
  })

  it('has one span with no tick when none is known', () => {
    expect(tickSpans([], t(1), t(2))).toEqual([{ tick: null, start: t(1), end: t(2) }])
  })
})

describe('systemTickTable', () => {
  const spans = tickSpans(TICKS, t(0, 0), t(4, 20))
  const system: SystemHistory = {
    history: [
      { updated_at: iso(0, 16), factions: [{ name_lower: 'alpha' }, { name_lower: 'beta' }] },
      { updated_at: iso(1, 18), factions: [{ name_lower: 'alpha' }, { name_lower: 'beta' }] },
      // Not visited between the day 2 and day 3 ticks
      { updated_at: iso(3, 15), factions: [{ name_lower: 'alpha' }] },
      { updated_at: iso(4, 15), factions: [{ name_lower: 'alpha' }, { name_lower: 'beta' }] },
    ],
    faction_history: [
      { faction_name: 'Alpha', updated_at: iso(0, 16), influence: 0.6, state: 'none' },
      { faction_name: 'Beta', updated_at: iso(0, 16), influence: 0.4, state: 'none' },
      { faction_name: 'Alpha', updated_at: iso(1, 18), influence: 0.62, state: 'boom' },
      { faction_name: 'Beta', updated_at: iso(1, 18), influence: 0.38, state: 'none' },
      { faction_name: 'Beta', updated_at: iso(3, 15), influence: 0, state: 'none', left: true },
      { faction_name: 'Beta', updated_at: iso(4, 15), influence: 0.05, state: 'none' },
    ],
  }

  it('gives one row per tick, newest first, with each faction’s value and change', () => {
    const table = systemTickTable(system, spans)
    expect(table.factions).toEqual(['Alpha', 'Beta'])
    expect(table.rows.map((r) => [r.tick, r.visited])).toEqual([
      [t(4, 14), true],
      [t(3, 14), true],
      [t(2, 14), false],
      [t(1, 14), true],
      [t(0, 14), true],
      [null, false],
    ])
    const [day4, day3, , day1, day0] = table.rows
    expect(day0!.cells).toEqual({ Alpha: { influence: 60, change: null }, Beta: { influence: 40, change: null } })
    expect(day1!.cells).toEqual({ Alpha: { influence: 62, change: 2 }, Beta: { influence: 38, change: -2 } })
    // A faction unchanged since its last record keeps its value; one that left is absent
    expect(day3!.cells).toEqual({ Alpha: { influence: 62, change: 0 }, Beta: 'absent' })
    // Back again: no change shown, as it starts afresh
    expect(day4!.cells).toEqual({ Alpha: { influence: 62, change: 0 }, Beta: { influence: 5, change: null } })
  })

  it('marks a present faction with no record yet in the window as unknown', () => {
    const table = systemTickTable(
      {
        history: [{ updated_at: iso(1, 16), factions: [{ name_lower: 'alpha' }, { name_lower: 'beta' }] }],
        faction_history: [
          { faction_name: 'Alpha', updated_at: iso(1, 16), influence: 0.6, state: 'none' },
          { faction_name: 'Beta', updated_at: iso(2, 16), influence: 0.4, state: 'none' },
        ],
      },
      spans,
    )
    const day1 = table.rows.find((r) => r.tick === t(1, 14))!
    expect(day1.cells).toEqual({ Alpha: { influence: 60, change: null }, Beta: 'unknown' })
  })

  it('fills such a faction from a record carried in from before the window (carryForward)', () => {
    const table = systemTickTable(
      {
        history: [{ updated_at: iso(1, 16), factions: [{ name_lower: 'alpha' }, { name_lower: 'beta' }] }],
        faction_history: [
          { faction_name: 'Beta', updated_at: iso(-2, 9), influence: 0.38, state: 'none' },
          { faction_name: 'Alpha', updated_at: iso(1, 16), influence: 0.6, state: 'none' },
          { faction_name: 'Beta', updated_at: iso(2, 16), influence: 0.4, state: 'none' },
        ],
      },
      spans,
    )
    const day1 = table.rows.find((r) => r.tick === t(1, 14))!
    expect(day1.cells).toEqual({ Alpha: { influence: 60, change: null }, Beta: { influence: 38, change: null } })
    const day2 = table.rows.find((r) => r.tick === t(2, 14))!
    expect(day2.cells.Beta).toEqual({ influence: 40, change: 2 })
  })
})

describe('factionTickSummary', () => {
  const spans = tickSpans(TICKS, t(0, 0), t(4, 20))
  const faction: FactionHistory = {
    history: [
      { system: 'Sol', updated_at: iso(0, 16), influence: 0.2, state: 'none' },
      { system: 'Sol', updated_at: iso(0, 20), influence: 0.21, state: 'none' },
      { system: 'Sol', updated_at: iso(2, 16), influence: 0.15, state: 'war' },
      { system: 'Sol', updated_at: iso(3, 16), influence: 0.25, state: 'boom' },
      { system: 'Lave', updated_at: iso(1, 16), influence: 0.1, state: 'none' },
      { system: 'Lave', updated_at: iso(2, 16), influence: 0, state: 'none', left: true },
    ],
  }

  it('summarises each system and keeps its last value at each tick, newest first', () => {
    const [sol, lave] = factionTickSummary(faction, spans)
    expect(sol).toEqual({
      system: 'Sol',
      start: 21,
      lowest: 15,
      highest: 25,
      latest: 25,
      change: 4,
      ticks: 3,
      series: [
        { tick: t(3, 14), influence: 25, change: 10, state: 'boom' },
        { tick: t(2, 14), influence: 15, change: -6, state: 'war' },
        { tick: t(0, 14), influence: 21, change: null, state: 'none' },
      ],
    })
    expect(lave).toMatchObject({ system: 'Lave', start: 10, latest: null, change: null, ticks: 2 })
    expect(lave!.series[0]).toEqual({ tick: t(2, 14), influence: null, change: null, state: 'none' })
  })

  it('starts from a record carried in from before the window (carryForward)', () => {
    const carried: FactionHistory = {
      history: [
        // Before the window: the value at its start
        { system: 'Mars', updated_at: iso(-3, 10), influence: 0.3, state: 'none' },
        { system: 'Mars', updated_at: iso(2, 16), influence: 0.35, state: 'boom' },
        // No change in the window at all
        { system: 'Vega', updated_at: iso(-5, 10), influence: 0.4, state: 'none' },
      ],
    }
    const rows = factionTickSummary(carried, spans)
    const mars = rows.find((r) => r.system === 'Mars')
    const vega = rows.find((r) => r.system === 'Vega')
    expect(mars).toMatchObject({ start: 30, lowest: 30, highest: 35, latest: 35, change: 5, ticks: 1 })
    expect(mars!.series).toEqual([{ tick: t(2, 14), influence: 35, change: 5, state: 'boom' }])
    expect(vega).toMatchObject({ start: 40, lowest: 40, highest: 40, latest: 40, change: null, ticks: 0, series: [] })
  })
})

describe('historyCsv', () => {
  const label = (state: string) => (state === 'boom' ? 'Boom' : state)

  it('lists every record oldest first, with the change from the same row’s last record', () => {
    const csv = historyCsv(
      systemCsvRecords({
        faction_history: [
          {
            faction_name: 'Alpha',
            updated_at: iso(1),
            influence: 0.62,
            state: 'boom',
            active_states: [{ state: 'boom' }],
          },
          { faction_name: 'Alpha', updated_at: iso(0), influence: 0.6, state: 'none' },
          { faction_name: 'Beta', updated_at: iso(1), influence: 0, state: 'none', left: true },
        ],
      }),
      { rowTitle: 'Faction', label },
    )
    expect(csv.split('\r\n')).toEqual([
      'Time (UTC),Faction,Influence (%),Change (points),State,Active states,Pending states,Recovering states,Left',
      `${iso(0)},Alpha,60,,none,,,,`,
      `${iso(1)},Alpha,62,2,Boom,Boom,,,`,
      `${iso(1)},Beta,,,,,,,yes`,
      '',
    ])
  })

  it('quotes commas and quotes, and keeps names that look like formulas from running', () => {
    const csv = historyCsv(
      factionCsvRecords({
        history: [
          { system: '=HYPERLINK("x")', updated_at: iso(0), influence: 0.1, state: 'none' },
          { system: 'A, B', updated_at: iso(0), influence: 0.1, state: 'none' },
        ],
      }),
      { rowTitle: 'System', label },
    )
    const [, first, second] = csv.split('\r\n')
    expect(first).toBe(`${iso(0)},"'=HYPERLINK(""x"")",10,,none,,,,`)
    expect(second).toBe(`${iso(0)},"A, B",10,,none,,,,`)
  })
})

describe('the time window', () => {
  it('makes the time axis span the window asked for', () => {
    const theme = { text: '#000', muted: '#333', grid: '#ccc', background: '#fff', palette: ['#00f'] }
    const option = influenceOption([], { theme, window: { min: t(0), max: t(10) } })
    expect(option.xAxis).toMatchObject({ type: 'time', min: t(0), max: t(10) })
    expect(influenceOption([], { theme }).xAxis).not.toHaveProperty('min')
  })
})
