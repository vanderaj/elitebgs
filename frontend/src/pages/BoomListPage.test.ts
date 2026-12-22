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
import type { BoomAcquisitions, BoomReinforcements } from '@/api/client'
import BoomListPage from './BoomListPage.vue'

// The API calls, stubbed: each test says what they answer
const api = vi.hoisted(() => ({
  acquisitions: (): Promise<unknown> => Promise.reject(new Error('not set')),
  reinforcements: (): Promise<unknown> => Promise.reject(new Error('not set')),
  calls: [] as string[],
}))
vi.mock('@/api/entities', () => ({
  fetchBoomAcquisitions: (power: string) => {
    api.calls.push(`acquisitions ${power}`)
    return api.acquisitions()
  },
  fetchBoomReinforcements: (power: string) => {
    api.calls.push(`reinforcements ${power}`)
    return api.reinforcements()
  },
}))

const CYCLE = '2026-12-17T07:00:00.000Z'
const faction = { _id: 'f1', name: 'Alpha Union' }

const ACQUISITIONS: BoomAcquisitions = {
  power: 'Aisling Duval',
  cycleStart: CYCLE,
  fortifiedRange: 20,
  strongholdRange: 30,
  systems: [
    {
      _id: 's1',
      name: 'Shinarui',
      controlling_faction: faction,
      influence: 0.65,
      active_states: [{ state: 'boom' }],
      updated_at: '2026-12-21T10:00:00.000Z',
      powerplay_updated_at: '2026-12-16T10:00:00.000Z',
      supporting: { _id: 's2', name: 'Dinuwa', state: 'fortified', distance: 1.8 },
      progress: 0.4072,
      contested: true,
      conflict_progress: [
        { power: 'Aisling Duval', progress: 0.4072 },
        { power: 'Edmund Mahon', progress: 0.31 },
      ],
    },
  ],
}

function reinforcement(_id: string, name: string, state: 'exploited' | 'fortified' | 'stronghold') {
  return { _id, name, state, controlling_faction: faction, active_states: [{ state: 'boom' }], reinforcement: 1200 }
}

const REINFORCEMENTS: BoomReinforcements = {
  power: 'Aisling Duval',
  cycleStart: CYCLE,
  systems: [reinforcement('s3', 'Bobo', 'exploited'), reinforcement('s4', 'Alpha Centauri', 'stronghold')],
}

async function setup(kind: 'acquisitions' | 'reinforcements', url: string, power: string | null = 'Aisling Duval') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/list', name: 'list', component: { template: '<div />' } },
      { path: '/guide', name: 'guide', component: { template: '<div />' } },
      { path: '/systems/:systemId', name: 'system-detail', component: { template: '<div />' } },
      { path: '/factions/:factionId', name: 'faction-detail', component: { template: '<div />' } },
    ],
  })
  await router.push(url)
  const wrapper = mount(BoomListPage, {
    props: { kind },
    global: {
      plugins: [
        createHead(),
        router,
        createTestingPinia({
          createSpy: vi.fn,
          stubActions: false,
          initialState: { auth: { user: { _id: 'u1', id: '1', username: 'cmdr', access: 'NORMAL', power } } },
        }),
        createVuetify({ components, directives }),
      ],
      stubs: { UpdatedAt: true, StateChips: true },
    },
  })
  await flushPromises()
  return { wrapper, router }
}

describe('BoomListPage', () => {
  beforeEach(() => {
    api.calls = []
    api.acquisitions = () => Promise.resolve(ACQUISITIONS)
    api.reinforcements = () => Promise.resolve(REINFORCEMENTS)
  })

  it("lists the pledged power's acquisitions, with the supporting system and progress", async () => {
    const { wrapper } = await setup('acquisitions', '/list')
    expect(api.calls).toEqual(['acquisitions Aisling Duval'])
    expect(wrapper.get('h1').text()).toBe('Boom Acquisitions')
    expect(wrapper.text()).toContain('1 system Aisling Duval could acquire.')
    const row = wrapper.get('tbody tr').text()
    for (const text of ['Shinarui', 'Alpha Union', 'Dinuwa', 'Fortified, 1.80 ly', '40.72%', 'Contested']) {
      expect(row).toContain(text)
    }
    expect(row).toContain('before this week’s cycle')
    expect(wrapper.get('table').attributes('aria-label')).toBe('Boom Acquisitions: Aisling Duval')
  })

  it('takes the power from the address before the pledge', async () => {
    await setup('acquisitions', '/list?power=Edmund%20Mahon')
    expect(api.calls).toEqual(['acquisitions Edmund Mahon'])
  })

  it('asks for a power when there is none in the address and no pledge', async () => {
    const { wrapper } = await setup('acquisitions', '/list?power=Nobody', null)
    expect(api.calls).toEqual([])
    expect(wrapper.get('[role=status]').text()).toBe('Choose a power to see its list.')
  })

  it('lists reinforcements with Exploited systems first', async () => {
    const { wrapper } = await setup('reinforcements', '/list')
    expect(api.calls).toEqual(['reinforcements Aisling Duval'])
    const rows = wrapper.findAll('tbody tr').map((row) => row.text())
    expect(rows[0]).toMatch(/^Exploited\s*Bobo/)
    expect(rows[1]).toMatch(/^Stronghold\s*Alpha Centauri/)
    expect(rows[0]).toContain('1,200')
  })

  it('says when the list could not be loaded', async () => {
    api.reinforcements = () => Promise.reject(new Error('down'))
    const { wrapper } = await setup('reinforcements', '/list')
    expect(wrapper.get('[role=status]').text()).toBe('The list could not be loaded. Try again later.')
  })
})
