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
import { aliases, mdi } from 'vuetify/iconsets/mdi-svg'
import { mdiArrowUp, mdiShieldOutline, mdiSwordCross } from '@mdi/js'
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
        // SVG icons, as the site uses
        createVuetify({ components, directives, icons: { defaultSet: 'mdi', aliases, sets: { mdi } } }),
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

  it('colours each chip by its category, and names it with hints to extend or end it in the tooltip', () => {
    const chips = mountChips([{ state: 'war', trend: 1 }, { state: 'lockdown' }, { state: 'nosuchstate' }]).findAll(
      '.v-chip',
    )
    expect(chips[0]!.classes()).toContain('text-state-conflict')
    expect(chips[0]!.attributes('title')).toBe(
      'Conflict state, trending up\nWin days: combat bonds, bounties, combat missions\nLength: until one side wins 4 days, 7 days at most',
    )
    expect(chips[1]!.classes()).toContain('text-state-security')
    expect(chips[1]!.attributes('title')).toBe(
      'Security state\nExtend: murders, illegal weapons, missions against it\nEnd: bounties: nothing else helps',
    )
    // A state new to the game has no hints yet
    expect(chips[2]!.attributes('title')).toBe('Other state')
  })

  it('marks each chip’s kind with an icon, before the name, and its trend after it', () => {
    const chips = mountChips([{ state: 'war', trend: 1 }, { state: 'lockdown' }]).findAll('.v-chip')
    const paths = (i: number) => chips[i]!.findAll('svg path').map((p) => p.attributes('d'))
    expect(paths(0)).toEqual([mdiSwordCross, mdiArrowUp])
    expect(paths(1)).toEqual([mdiShieldOutline])
  })

  it('says None when there are no states', () => {
    expect(mountChips([]).text()).toBe('None')
  })
})
