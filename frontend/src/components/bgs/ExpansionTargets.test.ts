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
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createRouter, createMemoryHistory } from 'vue-router'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import type { ExpansionTarget, ExpansionTargets as Result } from '@/api/client'
import ExpansionTargets from './ExpansionTargets.vue'

// The API call, stubbed: each test says what it answers
const api = vi.hoisted(() => ({
  answer: (): Promise<unknown> => Promise.resolve(null),
  calls: [] as string[],
}))
vi.mock('@/api/entities', () => ({
  fetchExpansionTargets: (id: string) => {
    api.calls.push(id)
    return api.answer()
  },
}))

function result(likely: Partial<ExpansionTarget> | null, targets: ExpansionTarget[] = []): Result {
  return {
    system: { _id: 's0', name: 'Wolf 629' },
    faction: { _id: 'f0', name: 'The Dark Wheel' },
    range: 20,
    extendedRange: 30,
    likely: likely && target(likely),
    targets,
  }
}

function target(t: Partial<ExpansionTarget>): ExpansionTarget {
  return {
    _id: 's1',
    name: "Veren's Stop",
    distance: 16.83,
    factions: 3,
    invasion: false,
    retreated: false,
    extended: false,
    ...t,
  }
}

async function setup() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      { path: '/systems/:systemId', name: 'system-detail', component: { template: '<div />' } },
      { path: '/factions/:factionId', name: 'faction-detail', component: { template: '<div />' } },
    ],
  })
  await router.push('/')
  const wrapper = mount(ExpansionTargets, {
    props: { systemId: 's0' },
    global: { plugins: [router, createTestingPinia({ createSpy: vi.fn }), createVuetify({ components, directives })] },
  })
  return wrapper
}

describe('ExpansionTargets', () => {
  beforeEach(() => {
    api.calls.length = 0
  })

  it('loads only when opened, then shows the most likely target and the list', async () => {
    const far = target({ _id: 's2', name: 'Far Away', distance: 25.5, extended: true, factions: 7, invasion: true })
    api.answer = () => Promise.resolve(result({}, [target({}), far]))
    const wrapper = await setup()
    expect(wrapper.get('h2').text()).toBe('Expansion targets')
    expect(api.calls).toEqual([])
    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(api.calls).toEqual(['s0'])
    expect(wrapper.text()).toContain("the most likely target is Veren's Stop (16.83 ly, 3 factions)")
    expect(wrapper.get('a[href="/systems/s2"]').text()).toBe('Far Away')
    expect(wrapper.text()).toContain('Invasion, After a misfire')
  })

  it('explains when the system has no coordinates or controller', async () => {
    api.answer = () => Promise.resolve(null)
    const wrapper = await setup()
    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="status"]').text()).toContain('missing one')
  })

  it('says when loading failed', async () => {
    api.answer = () => Promise.reject(new Error('down'))
    const wrapper = await setup()
    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="status"]').text()).toBe('The targets could not be loaded. Try again later.')
  })
})
