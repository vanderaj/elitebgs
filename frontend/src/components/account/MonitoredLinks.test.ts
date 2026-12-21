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
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from '@/router'
import { expectNoAxeViolations } from '@/test/axe'
import MonitoredLinks from './MonitoredLinks.vue'

async function mountLinks(user: object | null) {
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push('/')
  return mount(MonitoredLinks, {
    props: { kind: 'factions' },
    attachTo: document.body,
    global: {
      plugins: [
        router,
        createTestingPinia({ createSpy: vi.fn, initialState: { auth: { user, loaded: true } } }),
        createVuetify({ components, directives }),
      ],
    },
  })
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('MonitoredLinks', () => {
  it('links to each monitored faction, by name', async () => {
    const wrapper = await mountLinks({
      _id: 'u1',
      id: '1',
      username: 'cmdr',
      access: 'NORMAL',
      factions: [
        { id: 'f2', name: 'Zeta Corp' },
        { id: 'f1', name: 'Alpha Union' },
      ],
    })
    expect(wrapper.get('nav').attributes('aria-label')).toBe('Your factions')
    expect(wrapper.findAll('a').map((a) => [a.text(), a.attributes('href')])).toEqual([
      ['Alpha Union', '/factions/f1'],
      ['Zeta Corp', '/factions/f2'],
    ])
    await expectNoAxeViolations(wrapper.element)
  })

  it('shows nothing when logged out or monitoring none', async () => {
    expect((await mountLinks(null)).find('nav').exists()).toBe(false)
    expect((await mountLinks({ _id: 'u1', id: '1', access: 'NORMAL', factions: [] })).find('nav').exists()).toBe(false)
  })
})
