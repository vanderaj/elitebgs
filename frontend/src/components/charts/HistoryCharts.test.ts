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

import { createTestingPinia } from '@pinia/testing'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { useGameNamesStore } from '@/stores/gameNames'
import HistoryCharts from './HistoryCharts.vue'

// The history fetchers, stubbed: each test says what they answer, and the windows asked for are kept
const api = vi.hoisted(() => ({
  answer: (): Promise<unknown> => Promise.resolve(null),
  windows: [] as [number, number][],
  ticks: (): Promise<number[]> => Promise.resolve([]),
  tickWindows: [] as [number, number][],
}))
vi.mock('@/api/entities', () => ({
  fetchSystemHistory: (_id: string, { timeMin, timeMax }: { timeMin: number; timeMax: number }) => {
    api.windows.push([timeMin, timeMax])
    return api.answer()
  },
  fetchFactionHistory: () => api.answer(),
  fetchTickTimes: ({ timeMin, timeMax }: { timeMin: number; timeMax: number }) => {
    api.tickWindows.push([timeMin, timeMax])
    return api.ticks()
  },
}))

const NOW = Date.parse('2026-12-21T12:00:00Z')
const DAY = 24 * 60 * 60 * 1000

// One faction in Boom from 15 Dec to the end of the window
const HISTORY = {
  faction_history: [{ faction_name: 'Mother Gaia', updated_at: '2026-12-15T10:00:00Z', influence: 0.5, state: 'boom' }],
}

function mountCharts() {
  // The game names store is stubbed: name each value as itself, so labels can be sorted
  const pinia = createTestingPinia({ createSpy: vi.fn })
  vi.mocked(useGameNamesStore(pinia).name).mockImplementation((_kind, value) => value ?? '')
  return mount(HistoryCharts, {
    props: { kind: 'systems', id: 's1' },
    attachTo: document.body,
    global: {
      plugins: [pinia, createVuetify({ components, directives })],
      // The chart itself (ECharts) isn't under test: show the table rows it would get
      stubs: {
        HistoryChart: { props: ['chart'], template: '<pre class="rows">{{ JSON.stringify(chart.rows) }}</pre>' },
      },
    },
  })
}

/** The State chart's table rows: only the open tab is drawn, so open it first */
async function stateRows(wrapper: ReturnType<typeof mountCharts>) {
  const tab = wrapper.findAll('.v-tab').find((t) => t.text() === 'State')
  await tab!.trigger('click')
  await flushPromises()
  const rows = wrapper.findAll('.rows').map((r) => JSON.parse(r.text()) as { to?: string }[])
  return rows.find((r) => r[0]?.to !== undefined) ?? []
}

describe('HistoryCharts', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
    api.windows.length = 0
    api.tickWindows.length = 0
    api.answer = () => Promise.resolve(HISTORY)
    api.ticks = () => Promise.resolve([])
  })
  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('shows the last 10 days up to now by default, with open states lasting until Now', async () => {
    const wrapper = mountCharts()
    await flushPromises()
    expect(api.windows).toEqual([[NOW - 10 * DAY, NOW]])
    // Ticks from two days earlier, for the tick before the window
    expect(api.tickWindows).toEqual([[NOW - 12 * DAY, NOW]])
    // The record starts on 15 Dec, well into the window: the status says so
    expect(wrapper.get('[role="status"]').text()).toBe(
      'The last 10 days, to 21 Dec 2026, 12:00 UTC. The first record in this period is from 15 Dec 2026, 10:00 UTC.',
    )
    expect((await stateRows(wrapper))[0]!.to).toBe('Now')
  })

  it('hands each row’s influence line to the table beside it, and none when it fails', async () => {
    const wrapper = mountCharts()
    await flushPromises()
    const sent = wrapper.emitted('influence')!.at(-1)![0] as { lines: unknown[]; timeMin: number; period: string }
    expect(sent.lines.length).toBeGreaterThan(0)
    expect(sent.timeMin).toBe(NOW - 10 * DAY)
    expect(sent.period).toBe('over the last 10 days')
    api.answer = () => Promise.reject(new Error('systems: 400'))
    await wrapper.get('button[value="7"]').trigger('click')
    await flushPromises()
    expect(wrapper.emitted('influence')!.at(-1)).toEqual([null])
  })

  it('takes a custom range of UTC dates, and ends open states at its end (#220)', async () => {
    const wrapper = mountCharts()
    await flushPromises()
    await wrapper.get('button[value="custom"]').trigger('click')
    const [from, to] = wrapper.findAll('input[type="date"]')
    await from!.setValue('2026-12-10')
    await to!.setValue('2026-12-18')
    await flushPromises()
    expect(api.windows.at(-1)).toEqual([Date.parse('2026-12-10T00:00:00Z'), Date.parse('2026-12-19T00:00:00Z') - 1])
    expect(wrapper.get('[role="status"]').text()).toMatch(/^From 10 Dec 2026, 00:00 UTC to 18 Dec 2026, 23:59 UTC\./)
    expect((await stateRows(wrapper))[0]!.to).toBe('18 Dec 2026, 23:59 UTC')
  })

  it('asks for a shorter period when the API refuses one as too long', async () => {
    api.answer = () => Promise.reject(new Error('systems: 400'))
    const wrapper = mountCharts()
    await flushPromises()
    expect(wrapper.get('[role="status"]').text()).toBe(
      'There is too much history in that period to show at once. Choose a shorter one.',
    )
  })

  it('still shows the history when the ticks cannot be loaded', async () => {
    api.ticks = () => Promise.reject(new Error('ticks: 500'))
    const wrapper = mountCharts()
    await flushPromises()
    expect(wrapper.get('[role="status"]').text()).toMatch(/^The last 10 days/)
    expect((await stateRows(wrapper))[0]!.to).toBe('Now')
  })

  it('downloads every change as CSV, named after the system and the dates', async () => {
    const created: Blob[] = []
    const createObjectURL = vi.fn((blob: Blob) => {
      created.push(blob)
      return 'blob:csv'
    })
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }))
    let filename = ''
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      filename = this.download
    })
    const wrapper = mount(HistoryCharts, {
      props: { kind: 'systems', id: 's1', name: 'Lave' },
      attachTo: document.body,
      global: {
        plugins: [createTestingPinia({ createSpy: vi.fn }), createVuetify({ components, directives })],
        stubs: { HistoryChart: true },
      },
    })
    await flushPromises()
    vi.mocked(useGameNamesStore().name).mockImplementation((_kind, value) =>
      value === 'boom' ? 'Boom' : (value ?? ''),
    )
    const button = wrapper.findAll('button').find((b) => b.text() === 'Download every change (CSV)')
    await button!.trigger('click')
    expect(filename).toBe('lave-influence-2026-12-11-to-2026-12-21.csv')
    const text = await created[0]!.text()
    expect(text.split('\r\n')[1]).toBe('2026-12-15T10:00:00Z,Mother Gaia,50,,Boom,,,,')
    click.mockRestore()
    vi.unstubAllGlobals()
  })

  it('charts a faction’s 10 systems with the highest influence at first, and more on request', async () => {
    // 30 systems, S0 lowest to S29 highest
    const many = {
      history: Array.from({ length: 30 }, (_, i) => ({
        system: `S${String(i)}`,
        updated_at: '2026-12-15T10:00:00Z',
        influence: (i + 1) / 100,
        state: 'none',
      })),
    }
    api.answer = () => Promise.resolve(many)
    const wrapper = mount(HistoryCharts, {
      props: { kind: 'factions', id: 'f1' },
      attachTo: document.body,
      global: {
        plugins: [createTestingPinia({ createSpy: vi.fn }), createVuetify({ components, directives })],
        stubs: {
          HistoryChart: {
            props: ['chart'],
            template:
              '<pre class="chart">{{ JSON.stringify({ key: chart.key, label: chart.label, series: chart.option.series.length, rows: chart.rows.length }) }}</pre>',
          },
        },
      },
    })
    await flushPromises()
    const influence = () => JSON.parse(wrapper.get('.chart').text()) as { label: string; series: number; rows: number }
    expect(influence().series).toBe(10)
    // The table under the chart keeps every system
    expect(influence().rows).toBe(30)
    expect(influence().label).toContain(
      'It shows the 10 systems with the highest influence; the table below has all 30.',
    )
    expect(wrapper.text()).toContain(
      'The charts show the 10 of 30 systems with the highest influence; the tables list them all.',
    )
    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'Top 25')!
      .trigger('click')
    expect(influence().series).toBe(25)
    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'All')!
      .trigger('click')
    expect(influence().series).toBe(30)
    expect(wrapper.text()).toContain('The charts show all 30 systems.')
  })

  it('leaves out the systems the user hides, and puts them back when shown', async () => {
    const three = {
      history: ['Asura', 'Garuda', 'Saraswati'].map((system, i) => ({
        system,
        updated_at: '2026-12-15T10:00:00Z',
        influence: (i + 1) / 10,
        state: 'none',
      })),
    }
    api.answer = () => Promise.resolve(three)
    const wrapper = mount(HistoryCharts, {
      props: { kind: 'factions', id: 'f1', hiddenSystems: ['Garuda'] },
      attachTo: document.body,
      global: {
        plugins: [createTestingPinia({ createSpy: vi.fn }), createVuetify({ components, directives })],
        stubs: {
          HistoryChart: { props: ['chart'], template: '<pre class="chart">{{ chart.option.series.length }}</pre>' },
        },
      },
    })
    await flushPromises()
    const lines = () => (wrapper.emitted('influence')!.at(-1)![0] as { lines: { name: string }[] }).lines
    expect(wrapper.get('.chart').text()).toBe('2')
    expect(lines().map((l) => l.name)).not.toContain('Garuda')

    await wrapper.setProps({ hiddenSystems: [] })
    expect(wrapper.get('.chart').text()).toBe('3')
    expect(lines().map((l) => l.name)).toContain('Garuda')
  })

  it('offers no limit when there are 10 lines or fewer', async () => {
    const wrapper = mountCharts()
    await flushPromises()
    expect(wrapper.findAll('button').some((b) => b.text() === 'Top 10')).toBe(false)
  })

  it('says when lines start from a value recorded before the period (carried in)', async () => {
    api.answer = () =>
      Promise.resolve({
        faction_history: [
          { faction_name: 'Mother Gaia', updated_at: '2026-12-05T10:00:00Z', influence: 0.48, state: 'none' },
          ...HISTORY.faction_history,
        ],
      })
    const wrapper = mountCharts()
    await flushPromises()
    expect(wrapper.get('[role="status"]').text()).toBe(
      'The last 10 days, to 21 Dec 2026, 12:00 UTC. Lines start with the last value recorded before the period.',
    )
  })
})
