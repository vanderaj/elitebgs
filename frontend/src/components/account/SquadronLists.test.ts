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
import { createMemoryHistory, createRouter } from 'vue-router'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import type { AuthUser } from '@/api/auth'
import { routes } from '@/router'
import { useAuthStore } from '@/stores/auth'
import { expectNoAxeViolations } from '@/test/axe'
import FactionAdd from './FactionAdd.vue'
import SquadronLists from './SquadronLists.vue'

function f(id: string, name: string) {
  return { id, name, name_lower: name.toLowerCase() }
}

// stubPickers: axe in happy-dom misreads Vuetify's autocomplete (the Playwright run checks it)
function setup(user: Partial<AuthUser> = {}, { stubPickers = false } = {}) {
  const router = createRouter({ history: createMemoryHistory(), routes })
  const wrapper = mount(SquadronLists, {
    attachTo: document.body,
    global: {
      stubs: stubPickers ? { FactionAdd: true } : {},
      plugins: [
        router,
        createVuetify({ components, directives }),
        createTestingPinia({
          createSpy: vi.fn,
          stubActions: false,
          initialState: { auth: { user: { _id: 'u1', id: '1', username: 'cmdr', access: 'NORMAL', ...user } } },
        }),
      ],
    },
  })
  const auth = useAuthStore()
  auth.setSquadron = vi.fn(() => Promise.resolve(true))
  return { wrapper, auth }
}

function pickers(wrapper: ReturnType<typeof setup>['wrapper']) {
  return wrapper.findAllComponents(FactionAdd)
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('SquadronLists', () => {
  it('lists the primary, supported and enemy factions, with a box to add each kind', async () => {
    const { wrapper } = setup(
      {
        supported_factions: [{ ...f('p1', 'Prime Union'), primary: true }, f('s1', 'Second League')],
        enemy_factions: [f('e1', 'Foe Corp')],
      },
      { stubPickers: true },
    )
    expect(wrapper.findAll('h3').map((h) => h.text())).toEqual([
      'Primary faction',
      'Supported factions (1 of 10)',
      'Enemy factions (1 of 10)',
    ])
    expect(wrapper.text()).toContain('Prime Union')
    expect(wrapper.find('button[aria-label="Remove Foe Corp from enemy factions"]').exists()).toBe(true)
    // The primary is chosen: no box for it
    expect(pickers(wrapper).map((p) => p.props('label'))).toEqual(['Add a supported faction', 'Add an enemy faction'])
    await expectNoAxeViolations(wrapper.element)
  })

  it('saves a faction added to a list, keeping the others', async () => {
    const { wrapper, auth } = setup({ supported_factions: [f('s1', 'Second League')], enemy_factions: [] })
    pickers(wrapper).at(2)!.vm.$emit('pick', { id: 'e1', name: 'Foe Corp' })
    await flushPromises()
    expect(auth.setSquadron).toHaveBeenCalledWith({ primary: null, supported: ['s1'], enemies: ['e1'] })
    expect(wrapper.find('[role="status"]').text()).toBe('Saved: Foe Corp is now on your enemy list.')
  })

  it('moves a supported faction to primary', async () => {
    const { wrapper, auth } = setup({ supported_factions: [f('s1', 'Second League')] })
    pickers(wrapper).at(0)!.vm.$emit('pick', { id: 's1', name: 'Second League' })
    await flushPromises()
    expect(auth.setSquadron).toHaveBeenCalledWith({ primary: 's1', supported: [], enemies: [] })
  })

  it('refuses a faction already on the other side', async () => {
    const { wrapper, auth } = setup({ supported_factions: [f('s1', 'Second League')], enemy_factions: [] })
    pickers(wrapper).at(2)!.vm.$emit('pick', { id: 's1', name: 'Second League' })
    await flushPromises()
    expect(auth.setSquadron).not.toHaveBeenCalled()
    expect(wrapper.find('[role="status"]').text()).toBe('Second League is a supported faction. Remove it there first.')
  })

  it('removes a faction', async () => {
    const { wrapper, auth } = setup({
      supported_factions: [{ ...f('p1', 'Prime Union'), primary: true }],
      enemy_factions: [f('e1', 'Foe Corp'), f('e2', 'Other Foe')],
    })
    await wrapper.find('button[aria-label="Remove Foe Corp from enemy factions"]').trigger('click')
    await flushPromises()
    expect(auth.setSquadron).toHaveBeenCalledWith({ primary: 'p1', supported: [], enemies: ['e2'] })
  })
})
