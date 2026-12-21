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

import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useTicksStore } from './ticks'

const tick = { _id: 't1', time: '2026-12-19T14:05:31.000Z', updated_at: '2026-12-19T14:20:00.000Z' }

describe('ticks store', () => {
  beforeEach(() => setActivePinia(createPinia()))
  afterEach(() => vi.unstubAllGlobals())

  it('loads the latest tick from the public API', async () => {
    const fetchMock = vi.fn((request: Request) => {
      expect(new URL(request.url).pathname).toBe('/api/ebgs/v6/ticks')
      return Promise.resolve(new Response(JSON.stringify([tick]), { headers: { 'Content-Type': 'application/json' } }))
    })
    vi.stubGlobal('fetch', fetchMock)
    const ticks = useTicksStore()
    await ticks.loadCurrent()
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(ticks.current?.time).toBe(tick.time)
    expect(ticks.failed).toBe(false)
  })

  it('counts the hours from the latest tick to the last check, overdue from 24 (#295)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(new Response(JSON.stringify([tick]), { headers: { 'Content-Type': 'application/json' } })),
      ),
    )
    const ticks = useTicksStore()
    expect(ticks.hoursSinceTick).toBeNull()
    expect(ticks.overdue).toBe(false)
    vi.useFakeTimers({ now: Date.parse('2026-12-20T14:05:30.000Z'), toFake: ['Date'] })
    try {
      await ticks.loadCurrent()
      expect(ticks.hoursSinceTick).toBe(23)
      expect(ticks.overdue).toBe(false)
      vi.setSystemTime(Date.parse('2026-12-20T14:05:31.000Z'))
      await ticks.loadCurrent()
      expect(ticks.hoursSinceTick).toBe(24)
      expect(ticks.overdue).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('records a failure instead of throwing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('network down'))),
    )
    const ticks = useTicksStore()
    await ticks.loadCurrent()
    expect(ticks.current).toBeNull()
    expect(ticks.failed).toBe(true)
  })
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })

  it('loads the ticks in a window', async () => {
    const fetchMock = vi.fn((request: Request) => {
      const url = new URL(request.url)
      expect(url.pathname).toBe('/api/ebgs/v6/ticks')
      expect(url.searchParams.get('timeMin')).toBe('1000')
      expect(url.searchParams.get('timeMax')).toBe('2000')
      return Promise.resolve(json([tick]))
    })
    vi.stubGlobal('fetch', fetchMock)
    const ticks = useTicksStore()
    await ticks.loadHistory(1000, 2000)
    expect(ticks.history).toHaveLength(1)
    expect(ticks.historyLoading).toBe(false)
    expect(ticks.historyFailed).toBe(false)
  })

  it('keeps the newest request when an older answer arrives last', async () => {
    const answers: Array<() => void> = []
    vi.stubGlobal(
      'fetch',
      vi.fn((request: Request) => {
        const body = new URL(request.url).searchParams.get('timeMin') === '1' ? [] : [tick]
        return new Promise<Response>((resolve) => answers.push(() => resolve(json(body))))
      }),
    )
    const ticks = useTicksStore()
    const older = ticks.loadHistory(1, 2)
    const newer = ticks.loadHistory(3, 4)
    await vi.waitFor(() => expect(answers).toHaveLength(2))
    answers[1]!()
    await newer
    answers[0]!()
    await older
    expect(ticks.history).toHaveLength(1)
    expect(ticks.historyLoading).toBe(false)
  })

  it('records a failed window', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('', { status: 500 }))),
    )
    const ticks = useTicksStore()
    await ticks.loadHistory(1, 2)
    expect(ticks.history).toEqual([])
    expect(ticks.historyFailed).toBe(true)
  })
})
