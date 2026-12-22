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
import { FIELDS } from '@/fields'
import { routes } from '@/router'
import { expectNoAxeViolations } from '@/test/axe'
import DetailList from './DetailList.vue'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('DetailList', () => {
  it('draws each fact as a card that is still a term and its description, with a hidden icon', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes })
    await router.push('/')
    const wrapper = mount(DetailList, {
      props: {
        items: [
          { field: FIELDS.government, value: 'Democracy' },
          { field: FIELDS.population, value: undefined },
        ],
      },
      attachTo: document.body,
      global: {
        plugins: [router, createTestingPinia({ createSpy: vi.fn }), createVuetify({ components, directives })],
      },
    })
    const cards = wrapper.findAll('dl > .detail-card')
    expect(cards.map((c) => [c.get('dt').text(), c.get('dd').text()])).toEqual([
      ['Government', 'Democracy'],
      ['Population', '—'],
    ])
    for (const card of cards) expect(card.get('.detail-icon').attributes('aria-hidden')).toBe('true')
    await expectNoAxeViolations(wrapper.element)
  })

  it('gives a card the tooltip its item asks for', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes })
    await router.push('/')
    const wrapper = mount(DetailList, {
      props: {
        items: [
          { field: FIELDS.state, value: 'Boom', hint: 'Extend: trade' },
          { field: FIELDS.government, value: 'Democracy' },
        ],
      },
      global: {
        plugins: [router, createTestingPinia({ createSpy: vi.fn }), createVuetify({ components, directives })],
      },
    })
    const cards = wrapper.findAll('dl > .detail-card')
    expect(cards[0]!.attributes('title')).toBe('Extend: trade')
    expect(cards[1]!.attributes('title')).toBeUndefined()
  })

  it('shows a note under a value, inside its description', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes })
    await router.push('/')
    const wrapper = mount(DetailList, {
      props: { items: [{ field: FIELDS.powerplay, value: 'Edmund Mahon (Stronghold)', note: 'Reinforcement 1,849' }] },
      global: {
        plugins: [router, createTestingPinia({ createSpy: vi.fn }), createVuetify({ components, directives })],
      },
    })
    expect(wrapper.get('dd').text()).toBe('Edmund Mahon (Stronghold)Reinforcement 1,849')
    expect(wrapper.get('dd .detail-note').text()).toBe('Reinforcement 1,849')
  })
})
