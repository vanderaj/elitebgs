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
import { h } from 'vue'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import { VApp } from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from '@/router'
import { expectNoAxeViolations } from '@/test/axe'
import AppBar from './AppBar.vue'

async function mountBar(state: Record<string, unknown>) {
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push('/')
  const pinia = createTestingPinia({ initialState: state, stubActions: true, createSpy: vi.fn })
  return mount(
    { render: () => h(VApp, () => h(AppBar)) },
    {
      attachTo: document.body,
      global: { plugins: [pinia, router, createVuetify({ components, directives })] },
    },
  )
}

describe('AppBar', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('shows the last tick in game time', async () => {
    const wrapper = await mountBar({
      ticks: { current: { _id: 't', time: '2026-12-19T14:05:31.000Z', updated_at: '2026-12-19T14:20:00.000Z' } },
    })
    expect(wrapper.get('[aria-label="Last tick at 14:05 UTC"]').text()).toContain('14:05')
  })

  it('warns, in words and with an icon, when there has been no tick for a day (#295)', async () => {
    const wrapper = await mountBar({
      ticks: {
        current: { _id: 't', time: '2026-12-19T14:05:31.000Z', updated_at: '2026-12-19T14:20:00.000Z' },
        checkedAt: Date.parse('2026-12-20T16:30:00.000Z'),
      },
    })
    const button = wrapper.get('a[href$="tick"]')
    const label = button.attributes('aria-label') ?? ''
    // The test window is 1024px wide, below lg, where the warning takes its short form
    expect(label).toBe('Last tick at 14:05, 26 h without a tick (19 Dec 2026, 14:05 UTC)')
    // The visible text is part of the accessible name (WCAG 2.5.3; axe's label-content-name-mismatch,
    // which the Playwright run checks but this unit check doesn't)
    expect(button.text()).toContain('14:05, 26 h')
    expect(label).toContain(button.text().replace(/\s+/g, ' ').trim())
    await expectNoAxeViolations(wrapper.element)
  })

  it('does not warn within a day of the last tick', async () => {
    const wrapper = await mountBar({
      ticks: {
        current: { _id: 't', time: '2026-12-19T14:05:31.000Z', updated_at: '2026-12-19T14:20:00.000Z' },
        checkedAt: Date.parse('2026-12-20T14:00:00.000Z'),
      },
    })
    expect(wrapper.find('[aria-label="Last tick at 14:05 UTC"]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('No tick')
  })

  it('has no axe violations, logged out or logged in', async () => {
    for (const user of [null, { _id: 'a', id: '1', username: 'Cmdr', access: 'ADMIN' }]) {
      const wrapper = await mountBar({ auth: { user } })
      await expectNoAxeViolations(wrapper.element)
      wrapper.unmount()
      document.body.innerHTML = ''
    }
  })

  // Whether the name shows beside the logo depends on the width: e2e/a11y.spec.ts checks it at 960 and 1280px
  it('links home from the logo, before the searches', async () => {
    const wrapper = await mountBar({ auth: { user: null } })
    const home = wrapper.get('a[aria-label="Elite BGS home"]')
    expect(home.attributes('href')).toBe('/')
    const nav = wrapper.get('nav[aria-label="Main"]').element
    expect(home.element.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('links to the searches, markets, outfitting and the API without logging in, in that order', async () => {
    const wrapper = await mountBar({ auth: { user: null } })
    const nav = wrapper.get('nav[aria-label="Main"]')
    expect(nav.findAll('a').map((a) => [a.text(), a.attributes('href')])).toEqual([
      ['Systems', '/systems'],
      ['Factions', '/factions'],
      ['Stations', '/stations'],
      ['Markets', '/markets'],
      ['Outfitting', '/outfitting'],
    ])
    // The test window is 1024px wide, where the API link takes its short name
    expect(wrapper.get('a[href="/ebgs"]').text()).toBe('API')
  })

  it('offers login when logged out and the account menu when logged in', async () => {
    const loggedOut = await mountBar({ auth: { user: null } })
    expect(loggedOut.find('[aria-label="Log in"]').exists()).toBe(true)
    const loggedIn = await mountBar({ auth: { user: { _id: 'a', id: '1', username: 'Cmdr', access: 'NORMAL' } } })
    expect(loggedIn.find('[aria-label="Account"]').exists()).toBe(true)
    expect(loggedIn.find('[aria-label="Log in"]').exists()).toBe(false)
  })
})
