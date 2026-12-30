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
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Component } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import StationEquipment from './StationEquipment.vue'
import StationMarket from './StationMarket.vue'

// The API calls, stubbed: each test says what they answer
const api = vi.hoisted(() => ({
  market: (): Promise<unknown> => Promise.resolve(null),
  outfitting: (): Promise<unknown> => Promise.resolve(null),
  shipyard: (): Promise<unknown> => Promise.resolve(null),
  ids: [] as string[],
}))
vi.mock('@/api/markets', async (original) => ({
  ...(await original<typeof import('@/api/markets')>()),
  fetchStationMarket: (id: string) => {
    api.ids.push(id)
    return api.market()
  },
}))
vi.mock('@/api/outfitting', () => ({
  fetchStationOutfitting: () => api.outfitting(),
  fetchStationShipyard: () => api.shipyard(),
}))

const STATION = { _id: '6b274c779118d6590e5d39f6', name: 'Abell Hub' }
const REPORTED = { station: STATION, market_id: '3229716992', updated_at: '2026-12-30T05:56:06.000Z' }

const MARKET = {
  ...REPORTED,
  commodities: [
    {
      commodity: { symbol: 'explosives', name: 'Explosives', category: 'Chemicals', rare: false },
      buy_price: 204,
      sell_price: 184,
      stock: 596919,
      demand: 1,
      mean_price: 483,
    },
    {
      commodity: { symbol: 'grain', name: 'Grain', category: 'Foods', rare: false },
      buy_price: 0,
      sell_price: 520,
      stock: 0,
      demand: 4000,
    },
  ],
  prohibited: [{ symbol: 'slaves', name: 'Slaves', rare: false }],
}

async function mountWith(component: Component) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/markets', name: 'markets', component: { template: '<div />' } },
      { path: '/outfitting', name: 'outfitting', component: { template: '<div />' } },
      { path: '/guide', name: 'guide', component: { template: '<div />' } },
    ],
  })
  const wrapper = mount(component, {
    props: { stationId: STATION._id, stationName: STATION.name },
    global: {
      plugins: [router, createTestingPinia({ createSpy: vi.fn }), createVuetify({ components, directives })],
      stubs: { UpdatedAt: true },
    },
  })
  await flushPromises()
  return wrapper
}

describe('StationMarket', () => {
  beforeEach(() => {
    api.ids = []
    api.market = () => Promise.resolve(MARKET)
  })

  it('lists each commodity with the prices on the side the station trades, linking to the comparison', async () => {
    const wrapper = await mountWith(StationMarket)
    expect(api.ids).toEqual([STATION._id])
    expect(wrapper.get('[role=status]').text()).toBe('Sells 1 and buys 1 commodities, as last reported')
    expect(wrapper.text()).toContain('Illegal here')
    expect(wrapper.text()).toContain(': Slaves')
    const rows = wrapper.get('table[aria-label="Market of Abell Hub"]').findAll('tbody tr')
    expect(rows.map((r) => r.text())).toEqual([
      expect.stringMatching(/^Explosives\s*Chemicals\s*204 Cr\s*596,919\s*483 Cr$/),
      expect.stringMatching(/^Grain\s*Foods\s*520 Cr\s*4,000$/),
    ])
    expect(rows[0]?.get('a').attributes('href')).toBe('/markets?commodity=explosives&side=supply')
    expect(rows[1]?.get('a').attributes('href')).toBe('/markets?commodity=grain')
  })

  it('finds a commodity by name or category', async () => {
    const wrapper = await mountWith(StationMarket)
    await wrapper.get('input[type=text]').setValue('food')
    const rows = wrapper.get('table').findAll('tbody tr')
    expect(rows.map((r) => r.text())).toEqual([expect.stringMatching(/^Grain/)])
  })

  it('says when no market was reported, or it could not be loaded', async () => {
    api.market = () => Promise.resolve(null)
    expect((await mountWith(StationMarket)).get('[role=status]').text()).toBe('No market reported in the last 30 days.')
    api.market = () => Promise.reject(new Error('down'))
    expect((await mountWith(StationMarket)).get('[role=status]').text()).toBe(
      'The market could not be loaded. Try again later.',
    )
  })
})

describe('StationEquipment', () => {
  beforeEach(() => {
    api.outfitting = () =>
      Promise.resolve({
        ...REPORTED,
        modules: [
          { symbol: 'hpt_pulselaser_fixed_small', name: '1F Pulse Laser (Fixed)', category: 'hardpoint' },
          { symbol: 'int_hyperdrive_size5_class5', name: '5A Frame Shift Drive', category: 'standard' },
        ],
      })
    api.shipyard = () => Promise.resolve({ ...REPORTED, ships: [{ symbol: 'python', name: 'Python' }] })
  })

  it('groups the modules by category and links each ship to the stations selling it', async () => {
    const wrapper = await mountWith(StationEquipment)
    const statuses = wrapper.findAll('[role=status]').map((s) => s.text())
    expect(statuses).toEqual(['Sells 2 modules, as last reported', 'Sells 1 ship, as last reported'])
    const panels = wrapper.findAll('.v-expansion-panel-title').map((p) => p.text())
    expect(panels).toEqual(['Hardpoints (1)', 'Core internals (1)'])
    expect(wrapper.get('a[href="/outfitting?kind=ships&ship=python"]').text()).toBe('Python')
  })

  it('shows one when the other is missing or failed', async () => {
    api.outfitting = () => Promise.reject(new Error('down'))
    api.shipyard = () => Promise.resolve(null)
    const wrapper = await mountWith(StationEquipment)
    expect(wrapper.findAll('[role=status]').map((s) => s.text())).toEqual([
      'The outfitting could not be loaded. Try again later.',
      'No shipyard reported in the last 30 days.',
    ])
  })
})
