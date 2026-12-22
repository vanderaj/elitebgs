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
import { defineComponent, h, ref } from 'vue'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from '@/router'
import { expectNoAxeViolations } from '@/test/axe'
import type { StateCategoryKey } from '@/utils/stateCategories'
import PresenceTable, { type PresenceRow } from './PresenceTable.vue'
import StateKey from './StateKey.vue'

function row(name: string, active: string[], pending: string[] = []): PresenceRow {
  return {
    id: name.toLowerCase(),
    name,
    controlling: false,
    influence: 0.2,
    state: '',
    happiness: '',
    active: active.map((state) => ({ state })),
    pending: pending.map((state) => ({ state, trend: 0 })),
    recovering: [],
    updated: '2026-12-22T00:00:00.000Z',
  }
}

const ROWS = [row('Alpha', ['boom', 'lockdown']), row('Beta', ['boom']), row('Gamma', ['war'], ['civilunrest'])]

// The state key and the table, wired as the detail pages wire them
const Page = defineComponent({
  setup() {
    const kinds = ref<StateCategoryKey[]>([])
    return () => [
      h(StateKey, { modelValue: kinds.value, 'onUpdate:modelValue': (v: StateCategoryKey[]) => (kinds.value = v) }),
      h(PresenceTable, { rows: ROWS, kinds: kinds.value, linkTo: 'system', label: 'Alpha Union: systems' }),
    ]
  },
})

async function mountPage() {
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push('/')
  return mount(Page, {
    attachTo: document.body,
    global: {
      plugins: [
        router,
        createTestingPinia({ createSpy: vi.fn, stubActions: false }),
        createVuetify({ components, directives }),
      ],
    },
  })
}

function names(wrapper: Awaited<ReturnType<typeof mountPage>>) {
  return wrapper.findAll('tbody a').map((a) => a.text())
}

function chip(wrapper: Awaited<ReturnType<typeof mountPage>>, label: string) {
  const found = wrapper.findAll('button[aria-pressed]').find((b) => b.text() === label)
  if (!found) throw new Error(`No ${label} chip`)
  return found
}

describe('the state key as a filter', () => {
  it('shows only rows with a state of every kind selected, and all rows again when cleared', async () => {
    const wrapper = await mountPage()
    expect(names(wrapper)).toEqual(['Alpha', 'Beta', 'Gamma'])

    await chip(wrapper, 'Economic').trigger('click')
    expect(chip(wrapper, 'Economic').attributes('aria-pressed')).toBe('true')
    expect(names(wrapper)).toEqual(['Alpha', 'Beta'])

    await chip(wrapper, 'Security').trigger('click')
    expect(names(wrapper)).toEqual(['Alpha'])

    // Pending states count too
    await chip(wrapper, 'Economic').trigger('click')
    expect(names(wrapper)).toEqual(['Alpha', 'Gamma'])

    await chip(wrapper, 'Events').trigger('click')
    expect(wrapper.text()).toContain('None with states of every kind selected')

    await chip(wrapper, 'Events').trigger('click')
    await chip(wrapper, 'Security').trigger('click')
    expect(chip(wrapper, 'Security').attributes('aria-pressed')).toBe('false')
    expect(names(wrapper)).toEqual(['Alpha', 'Beta', 'Gamma'])
    await expectNoAxeViolations(wrapper.element)
    wrapper.unmount()
  })
})

describe('StateKey tooltips', () => {
  it('say which rows each kind shows, with the right article', () => {
    const wrapper = mount(StateKey, { global: { plugins: [createVuetify({ components, directives })] } })
    const titles = wrapper.findAll('[title]').map((el) => el.attributes('title'))
    expect(titles).toContain('Show only rows with a conflict state')
    expect(titles).toContain('Show only rows with an influence state')
    expect(titles).toContain('Show only rows with an economic state')
  })
})
