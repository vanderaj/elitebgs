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
import { createHead } from '@unhead/vue/client'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import OutfittingPage from './OutfittingPage.vue'

// The API calls, stubbed: each test says what they answer, and the queries are recorded
const api = vi.hoisted(() => ({
  modules: (): Promise<unknown> => Promise.resolve([]),
  stats: (): Promise<unknown> => Promise.reject(new Error('not set')),
  list: (): Promise<unknown> => Promise.reject(new Error('not set')),
  calls: [] as [string, unknown][],
}))
vi.mock('@/api/outfitting', () => ({
  fetchModules: () => api.modules(),
  fetchShips: () =>
    Promise.resolve([
      { symbol: 'anaconda', name: 'Anaconda' },
      { symbol: 'python', name: 'Python' },
    ]),
  fetchOutfittingStats: (query: unknown) => {
    api.calls.push(['outfitting stats', query])
    return api.stats()
  },
  fetchShipyardStats: (query: unknown) => {
    api.calls.push(['shipyard stats', query])
    return api.stats()
  },
  fetchOutfitting: (query: unknown) => {
    api.calls.push(['outfitting', query])
    return api.list()
  },
  fetchShipyards: (query: unknown) => {
    api.calls.push(['shipyards', query])
    return api.list()
  },
}))

const FSD = {
  symbol: 'int_hyperdrive_size5_class5',
  name: '5A Frame Shift Drive',
  group: 'Frame Shift Drive',
  category: 'standard',
  size: 5,
  rating: 'A',
}
const SCOOP = {
  symbol: 'int_fuelscoop_size5_class5',
  name: '5A Fuel Scoop',
  group: 'Fuel Scoop',
  category: 'internal',
  size: 5,
  rating: 'A',
}

const STATS = {
  modules: [FSD],
  groupBy: 'security',
  maxAge: 7,
  stations: 350,
  groups: [
    { value: 'low', stations: 81, selling: 24 },
    { value: 'medium', stations: 113, selling: 46 },
    { value: 'high', stations: 156, selling: 90 },
  ],
}

const LIST = {
  modules: [FSD],
  docs: [
    {
      market_id: '3228873472',
      station: { _id: 'st1', name: 'Yamazaki Landing', type: 'outpost', distance_from_star: 937.07 },
      system: { _id: 'sy1', name: 'WISE 0855-0714' },
      owner: { _id: 'f1', name: 'Hutton Orbital Truckers Co-Operative' },
      updated_at: '2026-12-30T04:56:22.000Z',
      owner_active_states: [{ state: 'blight' }],
      security_level: 'low',
      government: '$government_cooperative;',
      population: 34825,
      origin: 'original',
    },
  ],
  total: 1,
  limit: 10,
  page: 1,
  pages: 1,
  pagingCounter: 1,
  hasPrevPage: false,
  hasNextPage: false,
  prevPage: null,
  nextPage: null,
}

const NAMES = {
  government: { '$government_cooperative;': { name: 'Cooperative' } },
  state: { blight: { name: 'Blight' } },
  station: { outpost: { name: 'Outpost' } },
}

async function setup(url: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/outfitting', name: 'outfitting', component: { template: '<div />' } },
      { path: '/guide', name: 'guide', component: { template: '<div />' } },
      { path: '/systems/:systemId', name: 'system-detail', component: { template: '<div />' } },
      { path: '/stations/:stationId', name: 'station-detail', component: { template: '<div />' } },
      { path: '/factions/:factionId', name: 'faction-detail', component: { template: '<div />' } },
    ],
  })
  await router.push(url)
  const wrapper = mount(OutfittingPage, {
    global: {
      plugins: [
        createHead(),
        router,
        createTestingPinia({ createSpy: vi.fn, stubActions: false, initialState: { gameNames: { ids: NAMES } } }),
        createVuetify({ components, directives }),
      ],
      stubs: { UpdatedAt: true, StateChips: true, AvailabilityChart: true },
    },
  })
  await flushPromises()
  return { wrapper, router }
}

describe('OutfittingPage', () => {
  beforeEach(() => {
    api.calls = []
    api.modules = () => Promise.resolve([FSD, SCOOP])
    api.stats = () => Promise.resolve(STATS)
    api.list = () => Promise.resolve(LIST)
  })

  it('asks for a module before loading anything', async () => {
    const { wrapper } = await setup('/outfitting')
    expect(wrapper.get('h1').text()).toBe('Outfitting and shipyards')
    expect(wrapper.get('[role=status]').text()).toBe('Choose a module to see where it is sold.')
    expect(api.calls).toEqual([])
  })

  it('compares availability by security, low to high, with the filters from the address', async () => {
    const { wrapper } = await setup('/outfitting?module=int_hyperdrive_size5_class5&origin=original')
    expect(api.calls.filter(([what]) => what === 'outfitting stats')).toEqual([
      [
        'outfitting stats',
        { module: ['int_hyperdrive_size5_class5'], groupBy: 'security', maxAge: 7, origin: 'original' },
      ],
    ])
    const table = wrapper.get('table[aria-label="Stations selling 5A Frame Shift Drive by security"]')
    const rows = table.findAll('tbody tr').map((row) => row.text())
    expect(rows).toHaveLength(3)
    expect(rows[0]).toMatch(/^Low\s*81\s*24\s*30%$/)
    expect(rows[1]).toMatch(/^Medium\s*113\s*46\s*41%$/)
    expect(rows[2]).toMatch(/^High\s*156\s*90\s*58%$/)
  })

  it('lists where to buy, linking the station, system and owner', async () => {
    const { wrapper } = await setup('/outfitting?module=int_hyperdrive_size5_class5')
    expect(api.calls.filter(([what]) => what === 'outfitting')).toEqual([
      ['outfitting', { module: ['int_hyperdrive_size5_class5'], maxAge: 7, page: 1, limit: 10, sort: 'updated' }],
    ])
    expect(wrapper.get('h2#stock-list').text()).toBe('Where to buy 5A Frame Shift Drive')
    const row = wrapper.get('table[aria-label="Where to buy 5A Frame Shift Drive"] tbody tr')
    for (const text of ['Yamazaki Landing', 'Outpost', 'WISE 0855-0714', '937 ls', 'Low', 'Cooperative', 'Original']) {
      expect(row.text()).toContain(text)
    }
    expect(row.get('a[href="/stations/st1"]').text()).toBe('Yamazaki Landing')
    expect(row.get('a[href="/systems/sy1"]').text()).toBe('WISE 0855-0714')
    expect(row.get('a[href="/factions/f1"]').text()).toBe('Hutton Orbital Truckers Co-Operative')
  })

  it('names every module chosen, and asks for stations selling them all', async () => {
    const { wrapper } = await setup(
      '/outfitting?module=int_hyperdrive_size5_class5&module=int_fuelscoop_size5_class5&nearSystem=Sol&maxDistance=50',
    )
    expect(wrapper.get('h2#stock-list').text()).toBe('Where to buy 5A Frame Shift Drive and 5A Fuel Scoop')
    expect(api.calls.filter(([what]) => what === 'outfitting').at(-1)?.[1]).toMatchObject({
      module: ['int_hyperdrive_size5_class5', 'int_fuelscoop_size5_class5'],
      nearSystem: 'Sol',
      maxDistance: 50,
      sort: 'distance',
    })
  })

  it('switches to ships, dropping the modules chosen and keeping the filters', async () => {
    const { wrapper, router } = await setup('/outfitting?module=int_hyperdrive_size5_class5&security=high')
    await wrapper.get('input[type=radio][value=ships]').setValue(true)
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ kind: 'ships', security: ['high'] })
    expect(wrapper.get('[role=status]').text()).toBe('Choose a ship to see where it is sold.')

    await router.push('/outfitting?kind=ships&ship=python')
    await flushPromises()
    expect(api.calls.at(-1)?.[0]).toBe('shipyards')
    expect(api.calls.at(-1)?.[1]).toMatchObject({ ship: ['python'] })
    expect(wrapper.get('h2#stock-list').text()).toBe('Where to buy Python')
  })

  it('changes the grouping from the comparison', async () => {
    const { wrapper, router } = await setup('/outfitting?module=int_hyperdrive_size5_class5')
    const select = wrapper.getComponent({ name: 'VSelect' })
    select.vm.$emit('update:modelValue', 'government')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ module: ['int_hyperdrive_size5_class5'], groupBy: 'government' })
  })

  it("shows the API's reason when it refuses a search", async () => {
    const { MarketQueryError } = await import('@/api/markets')
    api.list = () => Promise.reject(new MarketQueryError('No system is named "Nowhere".'))
    const { wrapper } = await setup('/outfitting?module=int_hyperdrive_size5_class5&nearSystem=Nowhere')
    expect(wrapper.text()).toContain('No system is named "Nowhere".')
  })

  it('says when the modules could not be loaded', async () => {
    api.modules = () => Promise.reject(new Error('down'))
    const { wrapper } = await setup('/outfitting')
    expect(wrapper.text()).toContain('The list of modules could not be loaded. Try again later.')
  })
})
