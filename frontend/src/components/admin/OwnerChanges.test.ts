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

import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { OwnerChange } from '@/api/admin'
import { routes } from '@/router'
import { expectNoAxeViolations } from '@/test/axe'
import OwnerChanges from './OwnerChanges.vue'

const admin = vi.hoisted(() => ({ fetchOwnerChanges: vi.fn(), revertOwnerChange: vi.fn() }))
vi.mock('@/api/admin', () => admin)

// Vuetify positions overlays (the snackbar) against the visual viewport, which happy-dom lacks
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

function change(more: Partial<OwnerChange>): OwnerChange {
  return {
    _id: 'c1',
    installation_id: 'i1',
    installation: 'Phoenix Park',
    system_id: 's1',
    system: 'Colonia',
    faction_id: 'f2',
    faction: 'Jaques',
    previous_faction_id: 'f1',
    previous_faction: 'Colonia Council',
    previous_source: 'conflict',
    user_id: 'u1',
    username: 'SomeCmdr',
    changed_at: '2026-12-28T10:00:00.000Z',
    reverted_at: null,
    reverted_by_username: null,
    current: true,
    ...more,
  }
}

async function mountChanges() {
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push('/')
  const wrapper = mount(OwnerChanges, {
    attachTo: document.body,
    global: { plugins: [router, createVuetify({ components, directives })] },
  })
  await flushPromises()
  return wrapper
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

describe('OwnerChanges', () => {
  it('lists each change with who made it, and reverts only the current ones', async () => {
    admin.fetchOwnerChanges.mockResolvedValue({
      docs: [
        change({}),
        change({ _id: 'c2', current: false, username: null }),
        change({ _id: 'c3', current: false, reverted_at: '2026-12-28T11:00:00.000Z', reverted_by_username: 'Admin' }),
      ],
      total: 3,
    })
    admin.revertOwnerChange.mockResolvedValue({ ok: true })
    const wrapper = await mountChanges()
    const rows = wrapper.findAll('tbody tr')
    expect(rows[0]?.text()).toContain('Phoenix Park')
    expect(rows[0]?.text()).toContain('SomeCmdr')
    expect(rows[1]?.text()).toContain('Deleted account')
    expect(rows[1]?.text()).toContain('Replaced by a newer report')
    expect(rows[2]?.text()).toContain('by Admin')
    expect(wrapper.findAll('button').filter((b) => b.text() === 'Revert')).toHaveLength(1)
    await expectNoAxeViolations(wrapper.element)

    await wrapper.get(`button[aria-label="Revert Phoenix Park's owner to Colonia Council"]`).trigger('click')
    await flushPromises()
    expect(admin.revertOwnerChange).toHaveBeenCalledWith('c1')
    expect(admin.fetchOwnerChanges).toHaveBeenCalledTimes(2)
  })

  it('says when the changes could not be loaded', async () => {
    admin.fetchOwnerChanges.mockRejectedValue(new Error('owner changes: 500'))
    const wrapper = await mountChanges()
    expect(wrapper.get('[role="status"]').text()).toBe('Could not load the changes. Try again later.')
  })
})
