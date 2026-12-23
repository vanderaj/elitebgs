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

const STATIONS = [
  {
    _id: 's1',
    name: 'Jaques Station',
    type: 'orbis',
    controlling_minor_faction_cased: 'Colonia Council',
    controlling_minor_faction_id: 'f1',
    distance_from_star: 1086.6,
  },
]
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
    for (const path of ['/ebgs/v6/stations', '/ebgs/v6/installations']) {
      expect(api.GET).toHaveBeenCalledWith(
        path,
        expect.objectContaining({ params: { query: { systemId: ['sys1'], page: 1 } } }),
      )
    }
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
