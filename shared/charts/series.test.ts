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
import {
  escapeHtml,
  formatUtc,
  influenceOption,
  legendExtra,
  tickOption,
  timelineHeight,
  timelineOption,
  TITLE_HEIGHT,
} from './options.ts'
import { factionInfluence, factionTimeline, systemInfluence, systemTimeline, tickPoints, toTimeline } from './series.ts'

function t(day: number, hour = 0) {
  return `2026-12-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000Z`
}
function ms(day: number, hour = 0) {
  return Date.parse(t(day, hour))
}
const theme = { text: '#000', muted: '#555', grid: '#ccc', background: '#fff', palette: ['#111', '#222'] }

function record(faction_name: string, day: number, influence: number, extra = {}) {
  return {
    faction_name,
    updated_at: t(day),
    influence,
    state: 'none',
    ...extra,
  }
}

describe('systemInfluence', () => {
  const system = {
    factions: [{ name: 'Alpha', faction_details: { faction_presence: { updated_at: t(5) } } }],
    history: [
      { updated_at: t(1), factions: [{ name_lower: 'alpha' }, { name_lower: 'beta' }] },
      { updated_at: t(2), factions: [{ name_lower: 'alpha' }] },
    ],
    // Out of order on purpose: the builder sorts by time
    faction_history: [record('Alpha', 2, 0.6), record('Alpha', 1, 0.5), record('Beta', 1, 0.5)],
  }

  it('draws a line per faction in percent, running on to its latest update while present', () => {
    const [alpha] = systemInfluence(system)
    expect(alpha).toEqual({
      name: 'Alpha',
      points: [
        [ms(1), 50],
        [ms(2), 60],
        [ms(5), 60],
      ],
    })
  })

  it('leaves a gap where a faction had left, and does not extend a faction that has gone', () => {
    const beta = systemInfluence(system)[1]!
    expect(beta.points).toEqual([
      [ms(1), 50],
      [ms(2), null],
    ])
  })
})

describe('factionInfluence', () => {
  const leftAway = (time: string) => ({
    system: 'Away',
    updated_at: time,
    influence: 0,
    state: 'none',
    active_states: [],
    left: true,
  })
  const faction = {
    faction_presence: [{ system_name: 'Home', updated_at: t(3) }],
    history: [
      { system: 'Home', updated_at: t(1), influence: 0.4, state: 'boom', active_states: [{ state: 'boom' }] },
      { system: 'Away', updated_at: t(1, 1), influence: 0.1, state: 'war', active_states: [{ state: 'war' }] },
      leftAway(t(2)),
      { system: 'Home', updated_at: t(2), influence: 0.45, state: 'boom', active_states: [{ state: 'boom' }] },
      // It comes back later
      { system: 'Away', updated_at: t(4), influence: 0.05, state: 'none', active_states: [] },
    ],
  }

  it('leaves a gap from where the faction left a system until it returns', () => {
    const [home, away] = factionInfluence(faction)
    expect(home!.points).toEqual([
      [ms(1), 40],
      [ms(2), 45],
      [ms(3), 45],
    ])
    expect(away!.points).toEqual([
      [ms(1, 1), 10],
      [ms(2), null],
      [ms(4), 5],
    ])
  })

  it('ends every period in a system the faction left, and starts none', () => {
    const away = factionTimeline(faction, 'active', ms(10)).periods.filter((p) => p.row === 'Away')
    expect(away.map(({ value, start, end }) => ({ value, start, end }))).toEqual([
      { value: 'war', start: ms(1, 1), end: ms(2) },
      { value: 'none', start: ms(4), end: ms(10) },
    ])
  })
})

describe('timelines', () => {
  const now = ms(10)

  it('makes a period of each run of a value, the last lasting until now', () => {
    const timeline = toTimeline(
      [
        { row: 'A', time: ms(1), values: ['boom'] },
        { row: 'A', time: ms(2), values: ['boom'] },
        { row: 'A', time: ms(3), values: ['war'] },
        { row: 'A', time: ms(4), values: ['boom'] },
      ],
      now,
    )
    expect(timeline.periods.map((p) => [p.value, p.start, p.end])).toEqual([
      ['boom', ms(1), ms(3)],
      ['war', ms(3), ms(4)],
      ['boom', ms(4), now],
    ])
    expect(timeline.lanes).toEqual({ A: 1 })
  })

  it('puts states held at the same time in separate lanes, reusing a lane once it is free', () => {
    const timeline = toTimeline(
      [
        { row: 'A', time: ms(1), values: ['boom', 'expansion'] },
        { row: 'A', time: ms(2), values: ['expansion'] },
        { row: 'A', time: ms(3), values: ['expansion', 'war'] },
      ],
      now,
    )
    expect(timeline.lanes.A).toBe(2)
    expect(timeline.periods.map((p) => [p.value, p.lane])).toEqual([
      ['boom', 0],
      ['expansion', 1],
      ['war', 0],
    ])
  })

  it('shows no active state as None, and uses the state and happiness fields', () => {
    const system = {
      faction_history: [
        record('Alpha', 1, 0.5, { state: 'boom', happiness: '$faction_happinessband2;', active_states: [] }),
        record('Alpha', 2, 0.5, {
          state: 'boom',
          happiness: '$faction_happinessband2;',
          active_states: [{ state: 'boom' }],
        }),
      ],
    }
    expect(systemTimeline(system, 'active', now).periods.map((p) => p.value)).toEqual(['none', 'boom'])
    expect(systemTimeline(system, 'state', now).periods).toHaveLength(1)
    expect(systemTimeline(system, 'happiness', now).periods[0]!.value).toBe('$faction_happinessband2;')
    expect(factionTimeline({ history: [] }, 'state', now)).toEqual({ rows: [], lanes: {}, periods: [] })
  })
})

describe('tickPoints', () => {
  it('gives each tick its time of day, oldest first', () => {
    expect(tickPoints([{ time: t(2, 14) }, { time: t(1, 13) }])).toEqual([
      [ms(1, 13), 13 * 3600 * 1000],
      [ms(2, 14), 14 * 3600 * 1000],
    ])
  })
})

describe('options', () => {
  it('escapes player-supplied names in tooltips', () => {
    expect(escapeHtml(`<img src=x onerror="alert('x')">&`)).toBe(
      '&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt;&amp;',
    )
    const option = influenceOption([{ name: '<b>Evil</b>', points: [[ms(1), 50]] }], { theme })
    const html = option.tooltip.formatter([{ seriesName: '<b>Evil</b>', marker: '', value: [ms(1), 50] }])
    expect(html).toContain('&lt;b&gt;Evil&lt;/b&gt;: <b>50.00%</b>')
    const timeline = toTimeline([{ row: '<i>Row</i>', time: ms(1), values: ['boom'] }], ms(2))
    const states = timelineOption(timeline, (v) => v, { theme })
    expect(states.tooltip.formatter({ seriesName: 'boom', marker: '', value: [0, ms(1), ms(2), 0, 1] })).toContain(
      '&lt;i&gt;Row&lt;/i&gt;',
    )
  })

  it('formats times in UTC and sizes timelines by their lanes', () => {
    expect(formatUtc(ms(15, 3) + 20 * 60 * 1000)).toBe('15 Dec 2026, 03:20 UTC')
    const timeline = toTimeline(
      [
        { row: 'A', time: ms(1), values: ['x', 'y'] },
        { row: 'B', time: ms(1), values: ['x'] },
      ],
      ms(2),
    )
    expect(timelineHeight(timeline)).toBe(90 + (14 + 32) + (14 + 16))
    expect(
      timelineOption(timeline, (v) => v.toUpperCase(), { theme, labelWidth: 100 }).series.map((s) => s.name),
    ).toEqual(['X', 'Y'])
    expect(tickOption([], { theme }).yAxis.axisLabel.formatter(13.5 * 3600 * 1000)).toBe('13:30')
    expect(tickOption([], { theme }).yAxis.axisLabel.formatter(24 * 3600 * 1000)).toBe('24:00')
  })

  it('wraps an image legend instead of paging it, and makes room for it', () => {
    const names = Array.from({ length: 12 }, (_, i) => `Faction number ${i} of many`)
    const line = (name: string) => ({ name, points: [] })
    // The website pages through a long legend
    const page = influenceOption(names.map(line), { theme })
    expect(page.legend.type).toBe('scroll')
    expect(legendExtra(names, { theme })).toBe(0)
    // An image can't: its legend wraps, and the plot moves down by the extra lines
    const image = influenceOption(names.map(line), { theme, width: 1200, title: { text: 'T' } })
    expect(image.legend.type).toBe('plain')
    const extra = legendExtra(names, { theme, width: 1200 })
    expect(extra).toBeGreaterThan(0)
    expect(image.grid.top).toBe(64 + TITLE_HEIGHT + extra)
    // A short legend fits on one line
    expect(legendExtra(['A', 'B'], { theme, width: 1200 })).toBe(0)
  })
})
