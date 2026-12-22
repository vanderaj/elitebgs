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
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from '@/router'
import { expectNoAxeViolations } from '@/test/axe'
import TickDigest from './TickDigest.vue'

const api = vi.hoisted(() => ({
  fetchFactions: vi.fn(),
  fetchFactionHistoryEntries: vi.fn(),
  fetchSystemWithFactionHistory: vi.fn(),
}))
vi.mock('@/api/entities', () => api)

const TICK = '2026-12-21T18:00:00.000Z'
const AFTER = '2026-12-21T20:00:00.000Z'
const BEFORE = '2026-12-21T10:00:00.000Z'

function presence(system: string, influence: number, extra: object = {}) {
  return {
    system_id: `id-${system}`,
    system_name: system,
    system_name_lower: system.toLowerCase(),
    state: 'none',
    influence,
    happiness: '',
    active_states: [],
    pending_states: [],
    recovering_states: [],
    conflicts: [],
    updated_at: AFTER,
    ...extra,
  }
}

function entry(system: string, influence: number) {
  return {
    _id: `h-${system}`,
    system_id: `id-${system}`,
    system,
    system_lower: system.toLowerCase(),
    updated_at: BEFORE,
    updated_by: 'EDDN',
    state: 'none',
    influence,
    happiness: '',
    active_states: [],
    pending_states: [],
    recovering_states: [],
    conflicts: [],
  }
}

// Ten systems, each up 1 point since the tick, one of them with a pending Boom and a war
const SYSTEMS = Array.from({ length: 10 }, (_, i) => `System ${i + 1}`)
const FACTION = {
  _id: 'f1',
  name: 'Alpha Union',
  faction_presence: SYSTEMS.map((s, i) =>
    presence(
      s,
      0.2 + i / 100,
      i === 0
        ? {
            pending_states: [{ state: 'boom', trend: 0 }],
            conflicts: [
              {
                type: 'war',
                status: 'active',
                opponent_name: 'Beta Corp',
                opponent_name_lower: 'beta corp',
                opponent_faction_id: 'f2',
                station_id: null,
                stake: 'Alpha Port',
                stake_lower: 'alpha port',
                days_won: 2,
              },
            ],
          }
        : {},
    ),
  ),
}
const HISTORY = SYSTEMS.map((s, i) => entry(s, 0.19 + i / 100))

async function mountDigest(tick: string | null = TICK, hidden: string[] = []) {
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push('/')
  const wrapper = mount(TickDigest, {
    props: {
      factions: [{ id: 'f1', name: 'Alpha Union', name_lower: 'alpha union', hidden_systems: hidden }],
      systems: [],
    },
    attachTo: document.body,
    global: {
      plugins: [
        router,
        createTestingPinia({
          createSpy: vi.fn,
          // The real name lookup, so state chips show names
          stubActions: false,
          initialState: { ticks: { current: tick ? { _id: 't1', time: tick, updated_at: tick } : null } },
        }),
        createVuetify({ components, directives }),
      ],
    },
  })
  await flushPromises()
  return wrapper
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

describe('TickDigest', () => {
  it('lists what changed since the tick for what the user monitors', async () => {
    api.fetchFactions.mockResolvedValue([FACTION])
    api.fetchFactionHistoryEntries.mockResolvedValue(HISTORY)
    const wrapper = await mountDigest()

    expect(api.fetchFactionHistoryEntries).toHaveBeenCalledWith(
      'f1',
      expect.objectContaining({ timeMax: Date.parse(TICK) - 1 }),
    )
    expect(wrapper.get('[role="status"]').text()).toContain('all 10 systems updated')
    const headings = wrapper.findAll('h3').map((h) => h.text())
    expect(headings).toEqual(['Influence moves (10)', 'New pending states (1)', 'Conflicts (1)', 'Warnings (0)'])
    const text = wrapper.text()
    expect(text).toContain('up 1.00 points to 20.00%')
    expect(text).toContain('Boom')
    expect(text).toContain('War in System 1: Alpha Union (2 days won) v Beta Corp, over Alpha Port')
    expect(text).toContain('Nothing close to Expansion')
    await expectNoAxeViolations(wrapper.element)
  })

  it('shows the first 8 moves, and the rest on request', async () => {
    api.fetchFactions.mockResolvedValue([FACTION])
    api.fetchFactionHistoryEntries.mockResolvedValue(HISTORY)
    const wrapper = await mountDigest()

    const movesList = () => wrapper.findAll('ul')[0]!.findAll('li')
    expect(movesList()).toHaveLength(8)
    const more = wrapper.get('button[aria-label="Show all 10 influence moves"]')
    expect(more.attributes('aria-expanded')).toBe('false')
    await more.trigger('click')
    expect(movesList()).toHaveLength(10)
    const fewer = wrapper.get('button[aria-label="Show fewer influence moves"]')
    expect(fewer.attributes('aria-expanded')).toBe('true')
  })

  it('leaves out the systems the user hides, and follows changes without loading again', async () => {
    api.fetchFactions.mockResolvedValue([FACTION])
    api.fetchFactionHistoryEntries.mockResolvedValue(HISTORY)
    const wrapper = await mountDigest(TICK, ['id-System 1', 'id-System 2'])

    const headings = () => wrapper.findAll('h3').map((h) => h.text())
    expect(headings()).toEqual(['Influence moves (8)', 'New pending states (0)', 'Conflicts (0)', 'Warnings (0)'])
    expect(wrapper.text()).not.toContain('System 1:')

    await wrapper.setProps({
      factions: [{ id: 'f1', name: 'Alpha Union', name_lower: 'alpha union', hidden_systems: [] }],
    })
    expect(headings()).toEqual(['Influence moves (10)', 'New pending states (1)', 'Conflicts (1)', 'Warnings (0)'])
    expect(api.fetchFactions).toHaveBeenCalledTimes(1)
  })

  it('says when the moves could not be loaded', async () => {
    api.fetchFactions.mockRejectedValue(new Error('down'))
    api.fetchFactionHistoryEntries.mockResolvedValue([])
    const wrapper = await mountDigest()
    expect(wrapper.get('[role="status"]').text()).toBe('Could not load what changed. Try again later.')
    expect(wrapper.findAll('h3')).toHaveLength(0)
  })

  it('waits for a tick', async () => {
    const wrapper = await mountDigest(null)
    expect(wrapper.get('[role="status"]').text()).toBe('No tick known yet.')
    expect(api.fetchFactions).not.toHaveBeenCalled()
  })
})
