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
import FactionStations from './FactionStations.vue'

const api = vi.hoisted(() => ({ GET: vi.fn() }))
vi.mock('@/api/client', async (original) => ({ ...(await original<object>()), api }))

function station(n: number) {
  return {
    _id: `s${String(n)}`,
    name: `Station ${String(n)}`,
    system: 'Sol',
    system_id: 'sys1',
    type: n === 1 ? undefined : 'coriolis',
    economy: '$economy_industrial;',
  }
}

function answer(total: number, count = Math.min(total, 10)) {
  return Promise.resolve({ data: { docs: Array.from({ length: count }, (_, i) => station(i + 1)), total } })
}

async function mountStations() {
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push('/')
  const wrapper = mount(FactionStations, {
    props: { id: 'f1', name: 'Alpha Union' },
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

describe('FactionStations', () => {
  it('lists a page of the faction’s stations, and links to the search for all of them', async () => {
    api.GET.mockImplementation(() => answer(12))
    const wrapper = await mountStations()
    expect(api.GET).toHaveBeenCalledWith(
      '/ebgs/v6/stations',
      expect.objectContaining({ params: { query: { factionId: ['f1'], page: 1, limit: 10 } } }),
    )
    expect(wrapper.get('[role="status"]').text()).toBe(
      'Alpha Union controls 12 stations and settlements that Elite BGS has seen: 1 to 10.',
    )
    expect(wrapper.findAll('tbody tr')).toHaveLength(10)
    expect(wrapper.get('a[href="/stations/s2"]').text()).toBe('Station 2')
    expect(wrapper.get('a[href="/systems/sys1"]').text()).toBe('Sol')
    // A settlement only seen on approach has no type yet
    expect(wrapper.get('tbody tr').text()).toContain('Not known yet')
    const search = wrapper.get('a[href="/stations?faction=Alpha+Union"]')
    expect(search.text()).toBe('Search Alpha Union’s stations')
    await expectNoAxeViolations(wrapper.element)
  })

  it('says when the faction controls no station Elite BGS has seen', async () => {
    api.GET.mockImplementation(() => answer(0))
    const wrapper = await mountStations()
    expect(wrapper.get('[role="status"]').text()).toBe(
      'Alpha Union controls no station or settlement that Elite BGS has seen.',
    )
    expect(wrapper.find('table').exists()).toBe(false)
  })

  it('says when the stations could not be loaded', async () => {
    api.GET.mockImplementation(() => Promise.reject(new Error('down')))
    const wrapper = await mountStations()
    expect(wrapper.get('[role="status"]').text()).toBe('Could not load the stations. Try again later.')
  })
})
