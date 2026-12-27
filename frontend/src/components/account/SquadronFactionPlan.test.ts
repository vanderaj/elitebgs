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
import { describe, expect, it, vi } from 'vitest'
import { createRouter, createWebHistory } from 'vue-router'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import type { Faction } from '@/api/client'
import { sidesOf } from '@/utils/squadron'
import SquadronFactionPlan from './SquadronFactionPlan.vue'

type Presence = NonNullable<Faction['faction_presence']>[number]

const ID = 'aaaaaaaaaaaaaaaaaaaaaaaa'

function presence(system: string, influence: number): Presence {
  return {
    system_name: system,
    system_name_lower: system.toLowerCase(),
    system_id: system.padEnd(24, '0').slice(0, 24),
    state: 'none',
    influence,
    happiness: 'none',
    active_states: [],
    pending_states: [],
    recovering_states: [],
    conflicts: [],
    updated_at: '2026-12-26T00:00:00.000Z',
  }
}

// Calm and Quiet need nothing urgent; Edge is close to Retreat
const FACTION: Faction = {
  _id: ID,
  name: 'Test Alliance',
  name_lower: 'test alliance',
  government: '$government_democracy;',
  allegiance: 'independent',
  faction_presence: [presence('Calm', 0.3), presence('Quiet', 0.2), presence('Edge', 0.02)],
  updated_at: '2026-12-26T00:00:00.000Z',
}
const EDGE = 'Edge'.padEnd(24, '0')
const QUIET = 'Quiet'.padEnd(24, '0')

const { fetchFaction } = vi.hoisted(() => ({ fetchFaction: vi.fn() }))
vi.mock('@/api/entities', () => ({ fetchFaction }))

async function mountPlan(hidden: string[] | null) {
  fetchFaction.mockImplementation(() => Promise.resolve(FACTION))
  const factions = hidden
    ? [{ id: ID, name: 'Test Alliance', name_lower: 'test alliance', hidden_systems: hidden }]
    : []
  const router = createRouter({
    history: createWebHistory(),
    routes: [{ path: '/systems/:systemId', name: 'system-detail', component: { template: '<div />' } }],
  })
  const wrapper = mount(SquadronFactionPlan, {
    props: { id: ID, name: 'Test Alliance', side: 'supported', sides: sidesOf([], []) },
    global: {
      plugins: [
        router,
        createTestingPinia({
          createSpy: vi.fn,
          stubActions: false,
          initialState: { auth: { user: { _id: 'u1', id: '1', username: 'cmdr', access: 'NORMAL', factions } } },
        }),
        createVuetify({ components, directives }),
      ],
    },
  })
  await flushPromises()
  return wrapper
}

function systemNames(wrapper: Awaited<ReturnType<typeof mountPlan>>) {
  return wrapper.findAll('article h3').map((h) => h.text())
}

describe('SquadronFactionPlan', () => {
  it('shows every system of a faction the user does not monitor, with no hide controls', async () => {
    const wrapper = await mountPlan(null)
    expect(systemNames(wrapper)).toEqual(['Edge', 'Calm', 'Quiet'])
    expect(wrapper.text()).not.toContain('Choose systems')
  })

  it('leaves out the systems hidden elsewhere, and shows them on request', async () => {
    const wrapper = await mountPlan([QUIET])
    expect(systemNames(wrapper)).toEqual(['Edge', 'Calm'])
    expect(wrapper.text()).toContain('1 of 3 systems hidden.')
    expect(wrapper.text()).toContain('2 systems; 1 needs action now.')

    const show = wrapper.findAll('button').find((b) => b.text() === 'Show them')
    await show!.trigger('click')
    expect(systemNames(wrapper)).toEqual(['Edge', 'Calm', 'Quiet'])
    expect(wrapper.text()).toContain('shown for now')

    const hide = wrapper.findAll('button').find((b) => b.text() === 'Hide them')
    await hide!.trigger('click')
    expect(systemNames(wrapper)).toEqual(['Edge', 'Calm'])
  })

  it('still mentions a hidden system that needs action now', async () => {
    const wrapper = await mountPlan([EDGE])
    expect(systemNames(wrapper)).toEqual(['Calm', 'Quiet'])
    expect(wrapper.text()).toContain('2 systems; nothing urgent. 1 hidden system needs action now.')
  })
})
