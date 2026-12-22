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
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from '@/router'
import { expectNoAxeViolations } from '@/test/axe'
import type { InfluenceLines } from '@/utils/sparkline'
import PresenceTable, { type PresenceRow } from './PresenceTable.vue'

function row(name: string, influence: number, extra: Partial<PresenceRow> = {}): PresenceRow {
  return {
    id: name.toLowerCase(),
    name,
    controlling: false,
    influence,
    state: '',
    happiness: '',
    active: [],
    pending: [],
    recovering: [],
    updated: '2026-12-22T00:00:00.000Z',
    ...extra,
  }
}

// A system's factions: Alpha near Expansion, Beta and Gamma close enough for a conflict, Delta near Retreat
const ROWS = [
  row('Alpha', 0.76, { controlling: true }),
  row('Beta', 0.1, { assets: 1 }),
  row('Gamma', 0.09),
  row('Delta', 0.02),
]

async function mountTable(props: { filter?: string; influenceLines?: InfluenceLines } = {}) {
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push('/')
  return mount(PresenceTable, {
    props: { rows: ROWS, linkTo: 'faction' as const, label: 'Alpha: factions', ...props },
    attachTo: document.body,
    global: {
      plugins: [router, createTestingPinia({ createSpy: vi.fn }), createVuetify({ components, directives })],
    },
  })
}

describe('the table’s name', () => {
  it('is on the table element itself, for screen readers', async () => {
    const wrapper = await mountTable()
    expect(wrapper.get('table').attributes('aria-label')).toBe('Alpha: factions')
  })
})

function warningsByRow(wrapper: Awaited<ReturnType<typeof mountTable>>) {
  return Object.fromEntries(
    wrapper
      .findAll('tbody tr')
      .map((tr) => [
        tr.get('a').text(),
        tr.findAll('.influence-warnings .v-chip').map((chip) => chip.attributes('title')?.split(' (')[0] ?? ''),
      ]),
  )
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('PresenceTable warnings', () => {
  it('shows bars until the history has loaded', async () => {
    const wrapper = await mountTable()
    expect(wrapper.findAll('.influence-bar')).toHaveLength(ROWS.length)
    expect(wrapper.find('.sparkline').exists()).toBe(false)
  })

  it('marks influence close to Expansion, Retreat and a conflict, with the reason in words', async () => {
    const wrapper = await mountTable()
    expect(warningsByRow(wrapper)).toEqual({
      Alpha: ['Over 75% influence'],
      Beta: ['Within 2 points of Gamma'],
      Gamma: ['Within 2 points of Beta'],
      Delta: ['Under 2.5% influence'],
    })
    // Screen readers get the sentence, not just the chip's word
    expect(wrapper.text()).toContain('Retreat risk: Under 2.5% influence (2.0%): goes into Retreat unless native')
    await expectNoAxeViolations(wrapper.element)
  })

  it('draws a sparkline of each row, flat for one not updated in the window', async () => {
    const wrapper = await mountTable({
      influenceLines: {
        lines: [
          {
            name: 'Alpha',
            points: [
              [0, 70],
              [50, 76],
            ],
          },
        ],
        timeMin: 0,
        timeMax: 100,
        period: 'over the last 10 days',
      },
    })
    const rows = wrapper.findAll('tbody tr')
    expect(rows[0]!.get('.sparkline svg').attributes('aria-hidden')).toBe('true')
    expect(rows[0]!.text()).toContain('Up from 70.0% to 76.0% over the last 10 days')
    expect(rows[0]!.find('.influence-bar').exists()).toBe(false)
    // No record in the window: unchanged in it
    expect(rows[1]!.text()).toContain('Steady at 10.0% over the last 10 days')
    expect(rows.every((r) => !r.find('.influence-bar').exists())).toBe(true)
    await expectNoAxeViolations(wrapper.element)
  })

  it('finds rows by warning in the filter', async () => {
    const wrapper = await mountTable({ filter: 'conflict risk' })
    expect(wrapper.findAll('tbody a').map((a) => a.text())).toEqual(['Beta', 'Gamma'])
  })
})
