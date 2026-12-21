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
import HistoryCharts from './HistoryCharts.vue'

// The history fetchers, stubbed: each test says what they answer, and the windows asked for are kept
const api = vi.hoisted(() => ({
  answer: (): Promise<unknown> => Promise.resolve(null),
  windows: [] as [number, number][],
}))
vi.mock('@/api/entities', () => ({
  fetchSystemHistory: (_id: string, { timeMin, timeMax }: { timeMin: number; timeMax: number }) => {
    api.windows.push([timeMin, timeMax])
    return api.answer()
  },
  fetchFactionHistory: () => api.answer(),
}))

const NOW = Date.parse('2026-12-21T12:00:00Z')
const DAY = 24 * 60 * 60 * 1000

// One faction in Boom from 15 Dec to the end of the window
const HISTORY = {
  faction_history: [{ faction_name: 'Mother Gaia', updated_at: '2026-12-15T10:00:00Z', influence: 0.5, state: 'boom' }],
}

function mountCharts() {
  return mount(HistoryCharts, {
    props: { kind: 'systems', id: 's1' },
    attachTo: document.body,
    global: {
      plugins: [createTestingPinia({ createSpy: vi.fn }), createVuetify({ components, directives })],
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
    api.answer = () => Promise.resolve(HISTORY)
  })
  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('shows the last 10 days up to now by default, with open states lasting until Now', async () => {
    const wrapper = mountCharts()
    await flushPromises()
    expect(api.windows).toEqual([[NOW - 10 * DAY, NOW]])
    expect(wrapper.get('[role="status"]').text()).toBe('The last 10 days, to 21 Dec 2026, 12:00 UTC.')
    expect((await stateRows(wrapper))[0]!.to).toBe('Now')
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
    expect(wrapper.get('[role="status"]').text()).toBe('From 10 Dec 2026, 00:00 UTC to 18 Dec 2026, 23:59 UTC.')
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
})
