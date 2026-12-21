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

import type { FactionSystemSummary, SystemTickTable } from '@charts'
import { createTestingPinia } from '@pinia/testing'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { expectNoAxeViolations } from '@/test/axe'
import InfluenceTables from './InfluenceTables.vue'

const TICK = Date.parse('2026-12-20T14:00:00Z')
const DAY = 24 * 60 * 60 * 1000

function mountTables(props: { system?: SystemTickTable; faction?: FactionSystemSummary[] }) {
  return mount(InfluenceTables, {
    props,
    attachTo: document.body,
    global: {
      plugins: [createTestingPinia({ createSpy: vi.fn }), createVuetify({ components, directives })],
    },
  })
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('InfluenceTables', () => {
  it('shows a system’s ticks newest first, with values, changes and ticks not visited', async () => {
    const wrapper = mountTables({
      system: {
        factions: ['Alpha', 'Beta'],
        rows: [
          { tick: TICK, visited: true, cells: { Alpha: { influence: 62, change: 2 }, Beta: 'absent' } },
          { tick: TICK - DAY, visited: false, cells: {} },
          { tick: TICK - 2 * DAY, visited: true, cells: { Alpha: { influence: 60, change: null }, Beta: 'unknown' } },
        ],
      },
    })
    const rows = wrapper.findAll('tbody tr').map((r) => r.findAll('th, td').map((c) => c.text()))
    expect(rows).toEqual([
      ['20 Dec 2026, 14:00 UTC', '62.00% +2.00 points', 'Not present'],
      ['19 Dec 2026, 14:00 UTC', 'Not visited: no update arrived from this system before the next tick'],
      ['18 Dec 2026, 14:00 UTC', '60.00%', 'No record yet'],
    ])
    expect(wrapper.findAll('thead th').map((c) => c.text())).toEqual(['Tick (UTC)', 'Alpha', 'Beta'])
    await expectNoAxeViolations(wrapper.element)
  })

  it('summarises a faction’s systems, each opening to its ticks', async () => {
    const wrapper = mountTables({
      faction: [
        {
          system: 'Sol',
          start: 21,
          lowest: 15,
          highest: 25,
          latest: 25,
          change: 4,
          ticks: 2,
          series: [
            { tick: TICK, influence: 25, change: 10, state: 'boom' },
            { tick: TICK - DAY, influence: 15, change: null, state: 'war' },
          ],
        },
      ],
    })
    const cells = wrapper
      .findAll('tbody tr')
      .at(0)!
      .findAll('td')
      .map((c) => c.text())
    expect(cells.slice(0, 7)).toEqual(['Sol', '21.00%', '15.00%', '25.00%', '25.00%', '+4.00 points', '2'])
    const toggle = wrapper.get('button[aria-label="Ticks in Sol"]')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    const inner = wrapper.findAll('tbody tbody tr').map((r) => r.findAll('th, td').map((c) => c.text()))
    expect(inner[0]!.slice(0, 3)).toEqual(['20 Dec 2026, 14:00 UTC', '25.00%', '+10.00 points'])
    expect(inner[1]!.slice(0, 3)).toEqual(['19 Dec 2026, 14:00 UTC', '15.00%', ''])
    await expectNoAxeViolations(wrapper.element)
  })
})
