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

  it('records a failure instead of throwing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('network down')))
    )
    const ticks = useTicksStore()
    await ticks.loadCurrent()
    expect(ticks.current).toBeNull()
    expect(ticks.failed).toBe(true)
  })
})
