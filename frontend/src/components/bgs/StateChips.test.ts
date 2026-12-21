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
import { describe, expect, it, vi } from 'vitest'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import StateChips from './StateChips.vue'

function mountChips(states: Array<{ state: string; trend?: number }>) {
  return mount(StateChips, {
    props: { states: states as never },
    global: {
      plugins: [
        createTestingPinia({
          initialState: { gameNames: { ids: { state: { civilwar: { name: 'Civil War' }, boom: { name: 'Boom' } } } } },
          createSpy: vi.fn,
          // name() is a lookup, not something to stub
          stubActions: false,
        }),
        createVuetify({ components, directives }),
      ],
    },
  })
}

describe('StateChips', () => {
  it('names each state, and says its trend in words', () => {
    const wrapper = mountChips([
      { state: 'civilwar', trend: 1 },
      { state: 'boom', trend: -1 },
      { state: 'expansion', trend: 0 },
    ])
    const items = wrapper.findAll('li').map((li) => li.text())
    // Ordered by category: conflict, influence, economic
    expect(items).toEqual([
      'Civil War, Conflict, trending up',
      'Expansion, Influence, no trend',
      'Boom, Economic, trending down',
    ])
  })

  it('shows active states without a trend', () => {
    expect(
      mountChips([{ state: 'boom' }])
        .find('li')
        .text(),
    ).toBe('Boom, Economic')
  })

  it('colours each chip by its category and names it in the tooltip', () => {
    const chips = mountChips([{ state: 'war', trend: 1 }, { state: 'lockdown' }]).findAll('.v-chip')
    expect(chips[0]!.classes()).toContain('text-state-conflict')
    expect(chips[0]!.attributes('title')).toBe('Conflict state, trending up')
    expect(chips[1]!.classes()).toContain('text-state-security')
    expect(chips[1]!.attributes('title')).toBe('Security state')
  })

  it('says None when there are no states', () => {
    expect(mountChips([]).text()).toBe('None')
  })
})
