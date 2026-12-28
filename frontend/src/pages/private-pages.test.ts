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

// The profile, squadron and admin pages show nothing private to someone not logged in, and the
// admin page nothing to someone who isn't an administrator, nor ask the server for it. (The
// server refuses those requests anyway: backend/test/access.test.ts.)

import { createTestingPinia } from '@pinia/testing'
import { createHead } from '@unhead/vue/client'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Component } from 'vue'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from '@/router'
import AdminPage from './AdminPage.vue'
import ProfilePage from './ProfilePage.vue'
import SquadronPage from './SquadronPage.vue'

const admin = vi.hoisted(() => ({
  fetchUsers: vi.fn(),
  fetchHealth: vi.fn(),
  fetchOwnerChanges: vi.fn(),
  setAccess: vi.fn(),
  revertOwnerChange: vi.fn(),
}))
vi.mock('@/api/admin', () => admin)

const fetchSpy = vi.fn<typeof fetch>(() => Promise.resolve(new Response('{}')))
beforeEach(() => vi.stubGlobal('fetch', fetchSpy))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  document.body.innerHTML = ''
})

async function mountPage(page: Component, user: Record<string, unknown> | null, path = '/') {
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push(path)
  const wrapper = mount(page, {
    attachTo: document.body,
    global: {
      plugins: [
        router,
        createHead(),
        createTestingPinia({ createSpy: vi.fn, initialState: { auth: { user, loaded: true } } }),
        createVuetify({ components, directives }),
      ],
    },
  })
  await flushPromises()
  return wrapper
}

const NORMAL = { _id: 'u1', id: '1', username: 'Cmdr', access: 'NORMAL', factions: [], systems: [] }

/** The site's own account and admin endpoints asked for, by path */
function privateRequests(): string[] {
  return fetchSpy.mock.calls
    .map(([input]) => String(input instanceof Request ? input.url : input))
    .filter((url) => url.includes('/frontend') || url.includes('/auth/user/'))
}

describe('pages for logged-in users', () => {
  for (const [name, page, prompt] of [
    ['Profile', ProfilePage, 'Log in to see your profile.'],
    ['Squadron', SquadronPage, 'Log in to plan for the factions your squadron supports and opposes.'],
    ['Admin', AdminPage, 'Log in as an administrator to manage Elite BGS.'],
  ] as const) {
    it(`${name} asks anonymous visitors to log in, and asks the server for nothing private`, async () => {
      const wrapper = await mountPage(page, null)
      expect(wrapper.text()).toContain(prompt)
      expect(wrapper.find('table').exists()).toBe(false)
      expect(privateRequests()).toEqual([])
      for (const call of Object.values(admin)) expect(call).not.toHaveBeenCalled()
    })
  }

  it('Admin shows a logged-in user who is not an administrator nothing, on any tab', async () => {
    for (const tab of ['users', 'owners', 'health']) {
      const wrapper = await mountPage(AdminPage, NORMAL, `/admin?tab=${tab}`)
      expect(wrapper.text()).toContain('This page needs administrator access.')
      expect(wrapper.find('table').exists()).toBe(false)
      expect(wrapper.find('[role="tab"]').exists()).toBe(false)
      wrapper.unmount()
    }
    for (const call of Object.values(admin)) expect(call).not.toHaveBeenCalled()
    expect(privateRequests()).toEqual([])
  })
})
