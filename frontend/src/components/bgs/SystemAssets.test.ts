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
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from '@/router'
import { expectNoAxeViolations } from '@/test/axe'
import SystemAssets from './SystemAssets.vue'

const api = vi.hoisted(() => ({ GET: vi.fn() }))
vi.mock('@/api/client', async (original) => ({ ...(await original<object>()), api }))

const STATION = {
  _id: 's1',
  name: 'Jaques Station',
  type: 'orbis',
  controlling_minor_faction_cased: 'Colonia Council',
  controlling_minor_faction_id: 'f1',
  distance_from_star: 1086.6,
}
const STATIONS = [STATION]
const INSTALLATIONS = [
  { _id: 'i1', name: 'Phoenix Park', identified: true, last_seen: '2026-12-23T01:00:00Z' },
  {
    _id: 'i2',
    name: 'Empyrean Transmittal Hub',
    identified: false,
    controlling_minor_faction_cased: 'Colonia Council',
    controlling_minor_faction_id: 'f1',
    last_seen: '2026-12-22T01:00:00Z',
  },
]

function answers({ stations = STATIONS, installations = INSTALLATIONS } = {}) {
  api.GET.mockImplementation((path: string) =>
    Promise.resolve({
      data:
        path === '/ebgs/v6/installations'
          ? { docs: installations, total: installations.length }
          : { docs: stations, total: stations.length },
    }),
  )
}

async function mountAssets() {
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push('/')
  const wrapper = mount(SystemAssets, {
    props: { systemId: 'sys1', name: 'Colonia' },
    attachTo: document.body,
    global: {
      plugins: [
        router,
        createTestingPinia({ createSpy: vi.fn, stubActions: false }),
        createVuetify({ components, directives }),
      ],
    },
  })
  await flushPromises()
  return wrapper
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

describe('SystemAssets', () => {
  it('lists the system’s stations and installations, with what is known of each owner', async () => {
    answers()
    const wrapper = await mountAssets()
    // Stations start in type order (orbital, planetary, settlements), 10 to a page
    expect(api.GET).toHaveBeenCalledWith(
      '/ebgs/v6/stations',
      expect.objectContaining({
        params: { query: { systemId: ['sys1'], page: 1, limit: 10, sort: 'type', order: 'asc' } },
      }),
    )
    expect(api.GET).toHaveBeenCalledWith(
      '/ebgs/v6/installations',
      expect.objectContaining({ params: { query: { systemId: ['sys1'], page: 1, limit: 10 } } }),
    )
    const [stations, installations] = wrapper.findAll('table')
    expect(stations?.attributes('aria-label')).toBe('Colonia: stations')
    expect(wrapper.get('a[href="/stations/s1"]').text()).toBe('Jaques Station')
    expect(stations?.text()).toContain('1,087 ls')
    const rows = installations?.findAll('tbody tr') ?? []
    expect(rows[0]?.text()).toContain('Phoenix Park')
    expect(rows[0]?.text()).toContain('Yes, by a signal scan')
    expect(rows[0]?.text()).toContain('Unknown')
    expect(rows[1]?.text()).toContain('Not yet: named as a conflict stake')
    expect(rows[1]?.find('a[href="/factions/f1"]').text()).toBe('Colonia Council')
    await expectNoAxeViolations(wrapper.element)
  })

  it('sorts the stations by a column on the server, either way, and pages by 10, 25 or 50', async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({
      ...STATION,
      _id: `s${String(i)}`,
      name: `Port ${String(i)}`,
    }))
    answers({ stations: many })
    const wrapper = await mountAssets()
    const stationQueries = () =>
      api.GET.mock.calls
        .filter(([path]) => path === '/ebgs/v6/stations')
        .map(([, options]) => (options as { params: { query: Record<string, unknown> } }).params.query)
    const header = (label: string) => {
      const th = wrapper.findAll('th').find((cell) => cell.text().startsWith(label))
      if (!th) throw new Error(`no ${label} column`)
      return th
    }
    // The owner column is called Station owner here
    expect(header('Station owner').exists()).toBe(true)
    await header('Station owner').trigger('click')
    await flushPromises()
    expect(stationQueries().at(-1)).toMatchObject({ sort: 'owner', order: 'asc', page: 1 })
    await header('Station owner').trigger('click')
    await flushPromises()
    expect(stationQueries().at(-1)).toMatchObject({ sort: 'owner', order: 'desc' })
    // Clicking again keeps an order (must-sort) rather than dropping it
    await header('Distance from star').trigger('click')
    await flushPromises()
    expect(stationQueries().at(-1)).toMatchObject({ sort: 'distance', order: 'asc' })

    const table = wrapper.findAllComponents({ name: 'VDataTableServer' })[0]
    expect(table?.props('itemsPerPageOptions')).toEqual([10, 25, 50])
    table?.vm.$emit('update:itemsPerPage', 25)
    await flushPromises()
    expect(stationQueries().at(-1)).toMatchObject({ limit: 25, page: 1, sort: 'distance' })
    // The installations, one page of them, offer no other size
    expect(wrapper.findAllComponents({ name: 'VDataTableServer' })[1]?.props('itemsPerPageOptions')).toEqual([10])
  })

  it('says when no installation has been seen yet', async () => {
    answers({ installations: [] })
    const wrapper = await mountAssets()
    const statuses = wrapper.findAll('[role="status"]').map((s) => s.text())
    expect(statuses[1]).toBe(
      'No installations seen here yet. They are listed once a commander’s signal scan or a conflict names them.',
    )
    expect(wrapper.findAll('table')).toHaveLength(1)
  })
})
