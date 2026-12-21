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

import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { QuickResults } from '@/api/search'
import { routes } from '@/router'
import { expectNoAxeViolations } from '@/test/axe'
import QuickSearch from './QuickSearch.vue'

const { quickSearch, RateLimitedError } = vi.hoisted(() => {
  class RateLimitedError extends Error {}
  return { quickSearch: vi.fn(), RateLimitedError }
})
vi.mock('@/api/search', () => ({ QUICK_SEARCH_MIN: 2, quickSearch, RateLimitedError }))

function results(): QuickResults {
  const systems = Array.from({ length: 7 }, (_, i) => ({ _id: `s${String(i)}`, name: `Colonia ${String(i)}` }))
  return {
    systems: { docs: systems, total: 12 },
    factions: { docs: [{ _id: 'f1', name: 'Colonia Council' }], total: 1 },
    stations: { docs: [], total: 0 },
  } as unknown as QuickResults
}

async function setup() {
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push('/')
  const wrapper = mount(QuickSearch, {
    attachTo: document.body,
    global: { plugins: [router, createVuetify({ components, directives })] },
  })
  return wrapper
}

describe('QuickSearch', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    quickSearch.mockReset()
  })
  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('waits for a pause in typing, then shows the first matches of each kind with links to the rest', async () => {
    quickSearch.mockResolvedValue(results())
    const wrapper = await setup()
    await wrapper.get('input').setValue('Colo')
    await vi.advanceTimersByTimeAsync(299)
    expect(quickSearch).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(quickSearch).toHaveBeenCalledTimes(1)
    expect(quickSearch.mock.calls[0]?.[0]).toBe('Colo')

    expect(wrapper.get('[role="status"]').text()).toBe('Matches: 12 systems, 1 faction and 0 stations')
    const links = wrapper.findAll('a').map((a) => [a.text(), a.attributes('href')])
    // Five systems, then a link to the full search
    expect(links.slice(0, 6)).toEqual([
      ['Colonia 0', '/systems/s0'],
      ['Colonia 1', '/systems/s1'],
      ['Colonia 2', '/systems/s2'],
      ['Colonia 3', '/systems/s3'],
      ['Colonia 4', '/systems/s4'],
      ['All 12 systems', '/systems?q=Colo'],
    ])
    expect(links).toContainEqual(['Colonia Council', '/factions/f1'])
    expect(wrapper.text()).toContain('No matches')
    // axe schedules its own work on timers
    vi.useRealTimers()
    await expectNoAxeViolations(wrapper.element)
  })

  it('does not search with fewer than 2 characters, and clears the results', async () => {
    quickSearch.mockResolvedValue(results())
    const wrapper = await setup()
    await wrapper.get('input').setValue('C')
    await vi.advanceTimersByTimeAsync(1000)
    expect(quickSearch).not.toHaveBeenCalled()
    await wrapper.get('input').setValue('Co')
    await vi.advanceTimersByTimeAsync(300)
    expect(wrapper.findAll('a')).not.toHaveLength(0)
    await wrapper.get('input').setValue('C')
    await vi.advanceTimersByTimeAsync(300)
    expect(wrapper.findAll('a')).toHaveLength(0)
    expect(wrapper.get('[role="status"]').text()).toBe('')
  })

  it('makes one search for a burst of typing, and cancels a search that typing overtakes', async () => {
    let first: AbortSignal | undefined
    quickSearch.mockImplementation((_text: string, { signal }: { signal: AbortSignal }) => {
      first ??= signal
      return new Promise(() => undefined)
    })
    const wrapper = await setup()
    for (const text of ['Co', 'Col', 'Colo']) {
      await wrapper.get('input').setValue(text)
      await vi.advanceTimersByTimeAsync(100)
    }
    await vi.advanceTimersByTimeAsync(300)
    expect(quickSearch).toHaveBeenCalledTimes(1)
    await wrapper.get('input').setValue('Colon')
    expect(first?.aborted).toBe(true)
  })

  it('says so when the rate limit is reached', async () => {
    quickSearch.mockRejectedValue(new RateLimitedError())
    const wrapper = await setup()
    await wrapper.get('input').setValue('Colo')
    await vi.advanceTimersByTimeAsync(300)
    expect(wrapper.get('[role="status"]').text()).toBe(
      'Too many searches in a short time. Wait a minute and try again.',
    )
  })
})
