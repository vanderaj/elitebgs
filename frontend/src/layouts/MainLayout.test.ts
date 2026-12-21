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
import { createHead } from '@unhead/vue/client'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from '@/router'
import { useGameNamesStore } from '@/stores/gameNames'
import { expectNoAxeViolations } from '@/test/axe'
import App from '@/App.vue'

async function mountApp() {
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push('/')
  const wrapper = mount(App, {
    attachTo: document.body,
    global: {
      plugins: [
        createTestingPinia({ createSpy: vi.fn, initialState: { auth: { user: null } } }),
        router,
        createVuetify({ components, directives }),
        createHead(),
      ],
      stubs: { CookieNotice: true },
    },
  })
  await flushPromises()
  return { wrapper, router }
}

describe('MainLayout', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('has no axe violations', async () => {
    const { wrapper } = await mountApp()
    await expectNoAxeViolations(wrapper.element.ownerDocument.body)
  })

  it('starts with a skip link to the main content', async () => {
    const { wrapper } = await mountApp()
    const first = wrapper.element.ownerDocument.querySelector('a, button')
    expect(first?.textContent).toBe('Skip to main content')
    expect(first?.getAttribute('href')).toBe('#main')
    await wrapper.get('.skip-link').trigger('click')
    expect(document.activeElement?.id).toBe('main')
  })

  it('moves focus to the main content after navigating', async () => {
    const { router } = await mountApp()
    expect(document.activeElement?.id).not.toBe('main')
    await router.push('/about')
    await flushPromises()
    expect(document.activeElement?.id).toBe('main')
  })

  it('focuses the term a Guide link points to', async () => {
    const { router } = await mountApp()
    await router.push('/guide#influence')
    await flushPromises()
    expect(document.activeElement?.id).toBe('influence')
    expect(document.activeElement?.textContent).toBe('Influence')
  })

  it('asks for the game names on each page, from one place', async () => {
    const { router } = await mountApp()
    const names = useGameNamesStore()
    expect(names.load).toHaveBeenCalledTimes(1)
    await router.push('/about')
    await flushPromises()
    // The store skips the request when the names are already loaded or on their way
    expect(names.load).toHaveBeenCalledTimes(2)
  })
})
