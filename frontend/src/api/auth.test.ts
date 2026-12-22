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

import { describe, expect, it, vi } from 'vitest'
import { hideSystems, logout, monitor, pledge, unmonitor } from './auth'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('monitoring', () => {
  it('sends the id as the string the route reads, as JSON', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(json(true)))
    expect(await monitor('factions', 'f1', fetchFn)).toBe(true)
    expect(await monitor('systems', 's1', fetchFn)).toBe(true)
    expect(fetchFn.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
      ['/auth/user/monitor/factions', 'POST', '{"factions":"f1"}'],
      ['/auth/user/monitor/systems', 'POST', '{"systems":"s1"}'],
    ])
    expect(new Headers(fetchFn.mock.calls[0]![1]!.headers).get('Content-Type')).toBe('application/json')
  })

  it('reports failure when the server answers false', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(json(false)))
    expect(await monitor('factions', 'f1', fetchFn)).toBe(false)
  })

  it('stops monitoring by id in the query', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(json(true)))
    expect(await unmonitor('systems', 's1', fetchFn)).toBe(true)
    expect(fetchFn.mock.calls[0]![0]).toBe('/auth/user/monitor/systems?system=s1')
  })
})

describe('hiding systems', () => {
  it('replaces the hidden list of a monitored faction, as JSON', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(json(true)))
    expect(await hideSystems('f1', ['s1', 's2'], fetchFn)).toBe(true)
    const [url, init] = fetchFn.mock.calls[0]!
    expect([url, init?.method, init?.body]).toEqual([
      '/auth/user/monitor/factions/hidden',
      'PUT',
      '{"faction":"f1","systems":["s1","s2"]}',
    ])
    expect(new Headers(init!.headers).get('Content-Type')).toBe('application/json')
  })
})

describe('pledging to a power', () => {
  it('puts the power, or null for none, as JSON', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(json(true)))
    expect(await pledge('Aisling Duval', fetchFn)).toBe(true)
    expect(await pledge(null, fetchFn)).toBe(true)
    expect(fetchFn.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
      ['/auth/user/power', 'PUT', '{"power":"Aisling Duval"}'],
      ['/auth/user/power', 'PUT', '{"power":null}'],
    ])
    expect(new Headers(fetchFn.mock.calls[0]![1]!.headers).get('Content-Type')).toBe('application/json')
  })
})

describe('logging out', () => {
  it('posts, so other sites cannot log users out with a link', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(json(true)))
    expect(await logout(fetchFn)).toBe(true)
    const [url, init] = fetchFn.mock.calls[0]!
    expect([url, init?.method, init?.body]).toEqual(['/auth/logout', 'POST', undefined])
  })

  it('reports a refused logout', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(json({ message: 'Forbidden' }, 403)))
    expect(await logout(fetchFn)).toBe(false)
  })
})
