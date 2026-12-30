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
import type { BlackMarketQuery, MarketListQuery, MarketStatsQuery } from '@/api/markets'
import MarketsPage from './MarketsPage.vue'

// The API calls, stubbed: each test says what they answer, and the queries are recorded
const api = vi.hoisted(() => ({
  stats: (): Promise<unknown> => Promise.reject(new Error('not set')),
  list: (): Promise<unknown> => Promise.reject(new Error('not set')),
  blackMarkets: (): Promise<unknown> => Promise.reject(new Error('not set')),
  statsQueries: [] as unknown[],
  listQueries: [] as unknown[],
  blackMarketQueries: [] as unknown[],
}))
vi.mock('@/api/markets', async (original) => ({
  ...(await original<typeof import('@/api/markets')>()),
  fetchCommodities: () =>
    Promise.resolve([
      { symbol: 'agronomictreatment', name: 'Agronomic Treatment', category: 'Chemicals', rare: false },
      { symbol: 'gold', name: 'Gold', category: 'Metals', rare: false },
    ]),
  fetchMarketStats: (query: MarketStatsQuery) => {
    api.statsQueries.push(query)
    return api.stats()
  },
  fetchMarkets: (query: MarketListQuery) => {
    api.listQueries.push(query)
    return api.list()
  },
  fetchBlackMarkets: (query: BlackMarketQuery) => {
    api.blackMarketQueries.push(query)
    return api.blackMarkets()
  },
}))

const COMMODITY = { symbol: 'agronomictreatment', name: 'Agronomic Treatment', category: 'Chemicals', rare: false }
function quartiles(median: number) {
  return {
    min: median - 100,
    p25: median - 50,
    median,
    p75: median + 50,
    max: median + 100,
  }
}

const STATS = {
  commodity: COMMODITY,
  side: 'demand',
  groupBy: 'government',
  maxAge: 7,
  markets: 3,
  groups: [
    { value: '$government_anarchy;', markets: 1, trading: 1, price: quartiles(3500), quantity: quartiles(800) },
    { value: '$government_democracy;', markets: 2, trading: 0 },
  ],
}

const LIST = {
  commodity: COMMODITY,
  side: 'demand',
  docs: [
    {
      market_id: '3228342528',
      station: { _id: 'st1', name: 'Jaques Station', type: 'orbis', economy: '$economy_refinery;' },
      system: { _id: 'sy1', name: 'Colonia' },
      price: 3500,
      quantity: 800,
      updated_at: '2026-12-29T10:00:00.000Z',
      owner: { _id: 'f1', name: 'Jaques' },
      owner_active_states: [{ state: 'boom' }],
      security_level: 'low',
      government: '$government_anarchy;',
      population: 1000000,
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

const BLACK_MARKETS = {
  ...LIST,
  commodity: { symbol: 'gold', name: 'Gold', category: 'Metals', rare: false },
  average_price: 47000,
  docs: [
    {
      market_id: '3228342528',
      station: { _id: 'st1', name: 'Horch Port', type: 'orbis', distance_from_star: 412.4 },
      system: { _id: 'sy1', name: 'Arque' },
      updated_at: '2026-12-29T10:00:00.000Z',
      owner_active_states: [],
      security_level: 'low',
      government: '$government_anarchy;',
      origin: 'original',
      prohibited: [
        { symbol: 'slaves', name: 'Slaves', rare: false },
        { symbol: 'gold', name: 'Gold', rare: false },
      ],
    },
  ],
}

const NAMES = {
  economy: { '$economy_refinery;': { name: 'Refinery' }, '$economy_carrier;': { name: 'Private Enterprise' } },
  government: { '$government_anarchy;': { name: 'Criminal' }, '$government_democracy;': { name: 'Democracy' } },
  state: { boom: { name: 'Boom' }, none: { name: 'None' } },
  station: { orbis: { name: 'Orbis Starport' } },
}

async function setup(url: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/markets', name: 'markets', component: { template: '<div />' } },
      { path: '/guide', name: 'guide', component: { template: '<div />' } },
      { path: '/systems/:systemId', name: 'system-detail', component: { template: '<div />' } },
      { path: '/stations/:stationId', name: 'station-detail', component: { template: '<div />' } },
      { path: '/factions/:factionId', name: 'faction-detail', component: { template: '<div />' } },
    ],
  })
  await router.push(url)
  const wrapper = mount(MarketsPage, {
    global: {
      plugins: [
        createHead(),
        router,
        createTestingPinia({ createSpy: vi.fn, stubActions: false, initialState: { gameNames: { ids: NAMES } } }),
        createVuetify({ components, directives }),
      ],
      stubs: { UpdatedAt: true, StateChips: true, MarketPriceChart: true },
    },
  })
  await flushPromises()
  return { wrapper, router }
}

describe('MarketsPage', () => {
  beforeEach(() => {
    api.statsQueries = []
    api.listQueries = []
    api.blackMarketQueries = []
    api.blackMarkets = () => Promise.resolve(BLACK_MARKETS)
    api.stats = () => Promise.resolve(STATS)
    api.list = () => Promise.resolve(LIST)
  })

  it('asks for a commodity before loading anything', async () => {
    const { wrapper } = await setup('/markets')
    expect(wrapper.get('h1').text()).toBe('Markets')
    expect(wrapper.get('[role=status]').text()).toBe('Choose a commodity to compare its prices.')
    expect(api.statsQueries).toEqual([])
    expect(api.listQueries).toEqual([])
  })

  it('lists black markets without a commodity, and where illegal cargo is illegal with one', async () => {
    const { wrapper, router } = await setup('/markets?side=blackmarket&security=low')
    expect(wrapper.find('h2#market-stats').exists()).toBe(false)
    expect(api.statsQueries).toEqual([])
    expect(api.blackMarketQueries).toEqual([{ maxAge: 7, security: ['low'], page: 1, limit: 10, sort: 'updated' }])
    expect(wrapper.get('h2#black-market-list').text()).toBe('Black markets')
    const row = wrapper.get('table[aria-label="Black markets"] tbody tr')
    for (const text of ['Horch Port', 'Arque', '412 ls', 'Gold, Slaves', 'Low', 'Criminal']) {
      expect(row.text()).toContain(text)
    }

    await router.push('/markets?side=blackmarket&commodity=gold')
    await flushPromises()
    expect(api.blackMarketQueries.at(-1)).toMatchObject({ illegal: 'gold' })
    expect(wrapper.get('h2#black-market-list').text()).toBe('Black markets where Gold is illegal')
    expect(wrapper.text()).toContain('Galactic average price of Gold: 47,000 Cr a tonne')

    await wrapper.get('input[type=radio][value=stolen]').setValue(true)
    await flushPromises()
    expect(router.currentRoute.value.query).toMatchObject({ side: 'blackmarket', commodity: 'gold', cargo: 'stolen' })
    expect(api.blackMarketQueries.at(-1)).not.toHaveProperty('illegal')
  })

  it('compares prices by the chosen group, with the filters from the address', async () => {
    const { wrapper } = await setup(
      '/markets?commodity=agronomictreatment&groupBy=government&economy=%24economy_refinery%3B&minStrength=2&security=low',
    )
    expect(api.statsQueries).toEqual([
      {
        commodity: 'agronomictreatment',
        side: 'demand',
        groupBy: 'government',
        maxAge: 7,
        economy: ['$economy_refinery;'],
        minStrength: 2,
        security: ['low'],
      },
    ])
    expect(wrapper.text()).toContain('3 markets reported in the last 7 days; 1 of them buy Agronomic Treatment.')
    const table = wrapper.get('table[aria-label="Agronomic Treatment prices by government"]')
    const rows = table.findAll('tbody tr').map((row) => row.text())
    expect(rows[0]).toMatch(/^Criminal\s*1\s*1\s*3,400 Cr\s*3,450 Cr\s*3,500 Cr\s*3,550 Cr\s*3,600 Cr\s*800$/)
    expect(rows[1]).toMatch(/^Democracy\s*2\s*0$/)
    expect(wrapper.text()).toContain('Filters (3 in use)')
  })

  it('lists where to sell, linking the station, system and owner', async () => {
    const { wrapper } = await setup('/markets?commodity=agronomictreatment')
    expect(api.listQueries).toEqual([
      { commodity: 'agronomictreatment', side: 'demand', maxAge: 7, page: 1, limit: 10, sort: 'price' },
    ])
    expect(wrapper.get('h2#market-list').text()).toBe('Where to sell Agronomic Treatment')
    expect(wrapper.text()).toContain('1 station buys Agronomic Treatment: 1 to 1, best price first.')
    const row = wrapper.get('table[aria-label="Where to sell Agronomic Treatment"] tbody tr')
    for (const text of [
      'Jaques Station',
      'Orbis Starport',
      'Colonia',
      '3,500 Cr',
      '800',
      'Jaques',
      'Low',
      'Criminal',
    ]) {
      expect(row.text()).toContain(text)
    }
    expect(row.get('a[href="/stations/st1"]').text()).toBe('Jaques Station')
    expect(row.get('a[href="/factions/f1"]').text()).toBe('Jaques')
  })

  it('switches to buying, keeping the rest of the address', async () => {
    const { wrapper, router } = await setup('/markets?commodity=gold&security=high')
    const buy = wrapper.findAll('input[type=radio]').find((input) => input.attributes('value') === 'supply')
    await buy?.setValue(true)
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ commodity: 'gold', security: ['high'], side: 'supply' })
    expect(api.listQueries.at(-1)).toMatchObject({ commodity: 'gold', side: 'supply', security: ['high'] })
    expect(wrapper.get('h2#market-list').text()).toBe('Where to buy Gold')
  })

  it('searches near a system and shows the distance', async () => {
    api.list = () => Promise.resolve({ ...LIST, docs: LIST.docs.map((d) => ({ ...d, distance: 12.345 })) })
    const { wrapper } = await setup('/markets?commodity=gold&nearSystem=Colonia&maxDistance=20&sort=distance')
    expect(api.listQueries.at(-1)).toMatchObject({ nearSystem: 'Colonia', maxDistance: 20, sort: 'distance' })
    expect(wrapper.text()).toContain('1 station within 20 ly of Colonia buys Gold: 1 to 1, nearest first.')
    expect(wrapper.get('table[aria-label="Where to sell Gold"] tbody tr').text()).toContain('12.35 ly')
  })

  it("shows the API's reason when it refuses a search", async () => {
    const { MarketQueryError } = await import('@/api/markets')
    api.list = () => Promise.reject(new MarketQueryError('No system is named "Nowhere".'))
    const { wrapper } = await setup('/markets?commodity=gold&nearSystem=Nowhere')
    expect(wrapper.text()).toContain('No system is named "Nowhere".')
  })

  it('says when the comparison could not be loaded', async () => {
    api.stats = () => Promise.reject(new Error('down'))
    const { wrapper } = await setup('/markets?commodity=gold')
    expect(wrapper.text()).toContain('The comparison could not be loaded. Try again later.')
  })
})
