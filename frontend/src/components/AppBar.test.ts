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
import { h } from 'vue'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import { VApp } from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from '@/router'
import AppBar from './AppBar.vue'

const mountBar = async (state: Record<string, unknown>) => {
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push('/')
  const pinia = createTestingPinia({ initialState: state, stubActions: true, createSpy: vi.fn })
  return mount(
    { render: () => h(VApp, () => h(AppBar)) },
    {
      global: { plugins: [pinia, router, createVuetify({ components, directives })] }
    }
  )
}

describe('AppBar', () => {
  it('shows the last tick in game time', async () => {
    const wrapper = await mountBar({
      ticks: { current: { _id: 't', time: '2026-12-19T14:05:31.000Z', updated_at: '2026-12-19T14:20:00.000Z' } }
    })
    expect(wrapper.get('[aria-label="Last tick at 14:05 UTC"]').text()).toContain('14:05')
  })

  it('offers login when logged out and the account menu when logged in', async () => {
    const loggedOut = await mountBar({ auth: { user: null } })
    expect(loggedOut.find('[aria-label="Log in"]').exists()).toBe(true)
    const loggedIn = await mountBar({ auth: { user: { _id: 'a', id: '1', username: 'Cmdr', access: 'NORMAL' } } })
    expect(loggedIn.find('[aria-label="Account"]').exists()).toBe(true)
    expect(loggedIn.find('[aria-label="Log in"]').exists()).toBe(false)
  })
})
