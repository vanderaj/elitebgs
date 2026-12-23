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
import type { System } from '@/api/client'
import { routes } from '@/router'
import { expectNoAxeViolations } from '@/test/axe'
import SystemConflicts from './SystemConflicts.vue'

const api = vi.hoisted(() => ({ GET: vi.fn() }))
vi.mock('@/api/client', async (original) => ({ ...(await original<object>()), api }))

type Conflict = NonNullable<System['conflicts']>[number]

function side(
  name: string,
  factionId: string,
  stake: string,
  days: number,
  ids: { station?: string; installation?: string } = {},
) {
  return {
    name,
    name_lower: name.toLowerCase(),
    faction_id: factionId,
    stake,
    stake_lower: stake.toLowerCase(),
    station_id: ids.station ?? null,
    ...(ids.installation ? { installation_id: ids.installation } : {}),
    days_won: days,
  }
}

const CONFLICTS: Conflict[] = [
  {
    type: 'war',
    status: 'active',
    faction1: side('Uniting Arque', 'f1', 'Fujimoto Extraction Hub', 2, { installation: 'i1' }),
    faction2: side('Arque Blue Posse', 'f2', 'Lerner Enterprise', 1, { station: 's1' }),
  },
  {
    type: 'election',
    status: 'pending',
    faction1: side('Arque Commodities', 'f3', 'Nikitin Port', 0, { station: 's2' }),
    faction2: side('The Dark Wheel', 'f4', '', 0),
  },
]

async function mountConflicts(conflicts = CONFLICTS) {
  api.GET.mockResolvedValue({
    data: {
      docs: [
        { _id: 's1', name: 'Lerner Enterprise' },
        { _id: 's2', name: 'Nikitin Port', type: 'coriolis' },
      ],
      total: 2,
    },
  })
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push('/')
  const wrapper = mount(SystemConflicts, {
    props: { conflicts, updatedAt: '2026-12-23T01:00:00Z' },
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

describe('SystemConflicts', () => {
  it('says what kind of asset each side has at stake', async () => {
    const wrapper = await mountConflicts()
    expect(api.GET).toHaveBeenCalledOnce()
    expect(api.GET).toHaveBeenCalledWith(
      '/ebgs/v6/stations',
      expect.objectContaining({ params: { query: { id: ['s1', 's2'] } } }),
    )
    const rows = wrapper.findAll('tbody tr').map((r) => r.findAll('th, td').map((c) => c.text()))
    expect(rows[0]?.slice(1)).toEqual(['Fujimoto Extraction Hub', 'Installation', '2'])
    // A station with no type is a settlement only seen on approach
    expect(rows[1]?.slice(1)).toEqual(['Lerner Enterprise', 'Settlement', '1'])
    expect(rows[2]?.[2]).toBe('Coriolis')
    expect(rows[3]?.slice(1)).toEqual(['Nothing: it risks only influence', '—', '0'])
    expect(wrapper.get('a[href="/stations/s1"]').text()).toBe('Lerner Enterprise')
    await expectNoAxeViolations(wrapper.element)
  })

  it('says when there are none, without asking for stations', async () => {
    const wrapper = await mountConflicts([])
    expect(wrapper.text()).toContain('No conflicts in this system.')
    expect(api.GET).not.toHaveBeenCalled()
  })
})
