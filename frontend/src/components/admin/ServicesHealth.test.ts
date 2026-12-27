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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import type { HealthReport } from '@/api/admin'
import { expectNoAxeViolations } from '@/test/axe'
import ServicesHealth from './ServicesHealth.vue'

const admin = vi.hoisted(() => ({ fetchHealth: vi.fn() }))
vi.mock('@/api/admin', async (original) => ({ ...(await original<object>()), fetchHealth: admin.fetchHealth }))

function report(checkedAt: string, messages: number, eddn: 'up' | 'unreachable' = 'up'): HealthReport {
  return {
    checkedAt,
    services: [
      {
        name: 'Backend',
        status: 'up',
        details: { database: 'up', redis: 'disabled', version: '9.0.0', uptimeSeconds: 600, signedInSessions: 2 },
      },
      eddn === 'up'
        ? {
            name: 'EDDN listener',
            status: 'up',
            responseMs: 3,
            details: {
              healthy: true,
              database: 'up',
              lastMessageAt: checkedAt,
              messages,
              reconnects: 0,
              queue: {
                running: 1,
                waiting: 0,
                done: 900,
                failed: 0,
                dropped: 0,
                maxWaiting: 41,
                maxWaitingAt: '2026-12-23T01:12:03.000Z',
              },
              rejections: { unpopulated: 40, 'fleet-carrier': 12 },
            },
          }
        : { name: 'EDDN listener', status: 'unreachable', responseMs: 2000 },
      { name: 'Guild bot', status: 'not-configured' },
    ],
  }
}

function mountHealth() {
  return mount(ServicesHealth, {
    attachTo: document.body,
    global: { plugins: [createVuetify({ components, directives })] },
  })
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

describe('ServicesHealth', () => {
  it('shows each service’s status in words, the EDDN queue and its rejections', async () => {
    // axe waits on real timers
    vi.useRealTimers()
    admin.fetchHealth.mockResolvedValue(report('2026-12-23T04:00:00Z', 1000))
    const wrapper = mountHealth()
    await flushPromises()
    expect(wrapper.get('[role="status"]').text()).toBe('Every configured service is up.')
    const cards = wrapper.findAll('.v-card')
    expect(cards[0]?.text()).toContain('Up')
    expect(cards[0]?.text()).toContain('Signed in now2')
    expect(cards[2]?.text()).toContain('Not configured')
    const [queue, rejections] = cards[1]?.findAll('table') ?? []
    expect(queue?.get('caption').text()).toBe('EDDN queue')
    expect(queue?.findAll('tbody td').map((td) => td.text())).toEqual(['1', '0', '900', '0', '0', '41'])
    expect(queue?.findAll('tbody th').at(-1)?.text()).toBe('Most waiting at once (at 23 Dec 2026, 01:12 UTC)')
    expect(queue?.get('tbody th').text()).toBe('Being processed')
    expect(rejections?.findAll('tbody tr').map((tr) => tr.text())).toEqual(['unpopulated40', 'fleet-carrier12'])
    await expectNoAxeViolations(wrapper.element)
    wrapper.unmount()
  })

  it('checks again every 30 seconds, with the message rate between checks, and names what needs attention', async () => {
    admin.fetchHealth.mockResolvedValueOnce(report('2026-12-23T04:00:00Z', 1000))
    admin.fetchHealth.mockResolvedValueOnce(report('2026-12-23T04:00:30Z', 1060))
    admin.fetchHealth.mockResolvedValueOnce(report('2026-12-23T04:01:00Z', 0, 'unreachable'))
    const wrapper = mountHealth()
    await flushPromises()
    expect(wrapper.text()).not.toContain('Messages per minute')
    await vi.advanceTimersByTimeAsync(30_000)
    await flushPromises()
    expect(wrapper.text()).toContain('Messages per minute120')
    await vi.advanceTimersByTimeAsync(30_000)
    await flushPromises()
    expect(admin.fetchHealth).toHaveBeenCalledTimes(3)
    expect(wrapper.get('[role="status"]').text()).toBe('Needs attention: EDDN listener (not answering).')
    wrapper.unmount()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(admin.fetchHealth).toHaveBeenCalledTimes(3)
  })

  it('says when the check itself failed', async () => {
    admin.fetchHealth.mockRejectedValue(new Error('health: 500'))
    const wrapper = mountHealth()
    await flushPromises()
    expect(wrapper.get('[role="status"]').text()).toBe(
      'Couldn’t check the services. Elite BGS will try again in 30 seconds.',
    )
  })
})
