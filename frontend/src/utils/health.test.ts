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

import { describe, expect, it } from 'vitest'
import type { ServiceHealth } from '@/api/admin'
import { factsOf, formatUptime, messagesPerMinute, queueOf, rejectionsOf } from './health'

const NOW = Date.parse('2026-12-23T04:00:00Z')

const LISTENER: ServiceHealth = {
  name: 'EDDN listener',
  status: 'up',
  responseMs: 4,
  details: {
    healthy: true,
    database: 'up',
    lastMessageAt: '2026-12-23T03:59:00Z',
    messages: 37382,
    reconnects: 0,
    queue: { running: 1, waiting: 2, done: 22979, failed: 0, dropped: 5 },
    rejections: { unpopulated: 1393, 'fleet-carrier': 478, 'construction-site': 478 },
  },
}

describe('health', () => {
  it('lists what each service reports', () => {
    expect(factsOf(LISTENER, NOW)).toEqual([
      { label: 'Database', value: 'up' },
      { label: 'Last message', value: '1 minute ago' },
      { label: 'Messages since start', value: '37,382' },
      { label: 'Reconnects', value: '0' },
      { label: 'Answered in', value: '4 ms' },
    ])
    const backend: ServiceHealth = {
      name: 'Backend',
      status: 'up',
      details: { database: 'up', redis: 'disabled', version: '9.0.0', uptimeSeconds: 7500, signedInSessions: 3 },
    }
    expect(factsOf(backend, NOW).map((f) => f.value)).toEqual(['up', 'disabled', '9.0.0', '2 h 5 min', '3'])
    expect(factsOf({ name: 'Tick listener', status: 'unhealthy', details: { connectedAt: null } }, NOW)[0]).toEqual({
      label: 'Connected',
      value: 'never',
    })
    expect(factsOf({ name: 'Guild bot', status: 'not-configured' }, NOW)).toEqual([])
    expect(
      factsOf(
        {
          name: 'MCP server',
          status: 'up',
          responseMs: 3,
          details: { api: 'up', requests: 1200, limited: 2, busy: 0 },
        },
        NOW,
      ).map((f) => [f.label, f.value]),
    ).toEqual([
      ['Elite BGS API', 'up'],
      ['Requests since start', '1,200'],
      ['Refused, over the rate limit', '2'],
      ['Refused, too busy', '0'],
      ['Answered in', '3 ms'],
    ])
    // Not answering: no facts it didn't report
    expect(factsOf({ name: 'Tick listener', status: 'unreachable', responseMs: 2000 }, NOW)).toEqual([
      { label: 'No answer after', value: '2000 ms' },
    ])
  })

  it('formats uptime in the largest units that fit', () => {
    expect(formatUptime(59)).toBe('0 min')
    expect(formatUptime(3 * 86400 + 4 * 3600 + 5)).toBe('3 d 4 h')
  })

  it('works out messages per minute only between two reports', () => {
    expect(messagesPerMinute(undefined, { messages: 10, at: 1000 })).toBeUndefined()
    expect(messagesPerMinute({ messages: 100, at: 0 }, { messages: 160, at: 30_000 })).toBe(120)
    // A restarted listener counts from 0 again
    expect(messagesPerMinute({ messages: 100, at: 0 }, { messages: 5, at: 30_000 })).toBeUndefined()
  })

  it('reads the queue and the rejections, most first', () => {
    expect(queueOf(LISTENER)).toEqual({ running: 1, waiting: 2, done: 22979, failed: 0, dropped: 5 })
    expect(queueOf({ name: 'EDDN listener', status: 'unreachable' })).toBeUndefined()
    const withPeak: ServiceHealth = {
      ...LISTENER,
      details: {
        ...LISTENER.details,
        queue: {
          running: 1,
          waiting: 2,
          done: 3,
          failed: 0,
          dropped: 0,
          maxWaiting: 41,
          maxWaitingAt: '2026-12-23T01:12:03Z',
        },
      },
    }
    expect(queueOf(withPeak)).toMatchObject({ maxWaiting: 41, maxWaitingAt: '2026-12-23T01:12:03Z' })
    expect(rejectionsOf(LISTENER)).toEqual([
      { reason: 'unpopulated', count: 1393 },
      { reason: 'construction-site', count: 478 },
      { reason: 'fleet-carrier', count: 478 },
    ])
  })
})
