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
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import { VTextField } from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { useAuthStore } from '@/stores/auth'
import { expectNoAxeViolations } from '@/test/axe'
import HiddenSystems from './HiddenSystems.vue'

// Vuetify positions dialogs against the visual viewport, which happy-dom lacks
beforeAll(() => {
  vi.stubGlobal('visualViewport', {
    width: 1024,
    height: 768,
    scale: 1,
    offsetLeft: 0,
    offsetTop: 0,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })
})

const SYSTEMS = [
  { id: 's1', name: 'Sol', influence: 0.4 },
  { id: 's2', name: 'Lave', influence: 0.2 },
  { id: 's3', name: 'Leesti', influence: 0.3 },
]

function mountHidden(hidden: string[] = [], monitored = true) {
  const factions = monitored
    ? [{ id: 'f1', name: 'Alpha Union', name_lower: 'alpha union', hidden_systems: hidden }]
    : []
  const wrapper = mount(HiddenSystems, {
    props: { factionId: 'f1', factionName: 'Alpha Union', systems: SYSTEMS },
    attachTo: document.body,
    global: {
      plugins: [
        createTestingPinia({
          createSpy: vi.fn,
          // isMonitored and hiddenSystems read the user: real; saving is a stub
          stubActions: false,
          initialState: { auth: { user: { _id: 'u1', id: '1', username: 'cmdr', access: 'NORMAL', factions } } },
        }),
        createVuetify({ components, directives }),
      ],
    },
  })
  const auth = useAuthStore()
  auth.setHiddenSystems = vi.fn(() => Promise.resolve(true))
  return { wrapper, auth }
}

function dialog() {
  return document.querySelector('.v-overlay-container .v-card') as HTMLElement
}

function button(root: ParentNode, name: string | RegExp) {
  const found = [...root.querySelectorAll('button')].find((b) =>
    typeof name === 'string' ? b.textContent.trim() === name : name.test(b.textContent.trim()),
  )
  if (!found) throw new Error(`no button ${String(name)}`)
  return found
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('HiddenSystems', () => {
  it('shows nothing for a faction the user doesn’t monitor', () => {
    expect(mountHidden([], false).wrapper.html()).not.toContain('button')
  })

  it('says how many systems are hidden, and shows them for now on request', async () => {
    const { wrapper } = mountHidden(['s2', 'gone'])
    // An id of a system the faction has left doesn't count
    expect(wrapper.get('[role="status"]').text()).toBe('1 of 3 systems hidden.')
    const toggle = wrapper.get('button[aria-pressed]')
    expect(toggle.text()).toBe('Show them')
    await toggle.trigger('click')
    expect(wrapper.emitted('update:showHidden')).toEqual([[true]])
    await wrapper.setProps({ showHidden: true })
    expect(wrapper.get('[role="status"]').text()).toBe('1 of 3 systems hidden, shown for now.')
    await expectNoAxeViolations(wrapper.element)
  })

  it('hides all but the systems ticked in the dialog, and saves that list', async () => {
    const { wrapper, auth } = mountHidden()
    expect(wrapper.get('[role="status"]').text()).toBe('All systems shown.')
    await wrapper.get('button:not([aria-pressed])').trigger('click')
    await vi.waitFor(() => expect(dialog()).toBeTruthy())
    // Listed by influence
    const labels = [...dialog().querySelectorAll('label')].map((l) => l.textContent.trim())
    expect(labels.slice(-3)).toEqual(['Sol (40.00%)', 'Leesti (30.00%)', 'Lave (20.00%)'])
    button(dialog(), 'Hide all 3').click()
    await wrapper.vm.$nextTick()
    // Then tick Leesti
    const leesti = [...dialog().querySelectorAll('input[type="checkbox"]')].find((input) =>
      input.closest('.v-input')?.textContent.includes('Leesti'),
    ) as HTMLInputElement
    leesti.click()
    await wrapper.vm.$nextTick()
    expect(dialog().textContent).toContain('1 of 3 systems shown')
    button(dialog(), 'Save').click()
    await vi.waitFor(() => expect(auth.setHiddenSystems).toHaveBeenCalled())
    expect(auth.setHiddenSystems).toHaveBeenCalledWith('f1', ['s1', 's2'])
  })

  it('shows and hides only the systems the filter finds', async () => {
    const { wrapper, auth } = mountHidden()
    await wrapper.get('button:not([aria-pressed])').trigger('click')
    await vi.waitFor(() => expect(dialog()).toBeTruthy())
    // The dialog is teleported out of the wrapper, but still in its component tree
    await wrapper.getComponent(VTextField).setValue('e')
    button(dialog(), 'Hide these 2').click()
    await wrapper.vm.$nextTick()
    button(dialog(), 'Save').click()
    await vi.waitFor(() => expect(auth.setHiddenSystems).toHaveBeenCalled())
    expect(auth.setHiddenSystems).toHaveBeenCalledWith('f1', ['s3', 's2'])
  })
})
