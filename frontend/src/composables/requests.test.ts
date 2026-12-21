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

import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { useDebounce } from './useDebounce'
import { useLatestRequest } from './useLatestRequest'

afterEach(() => {
  vi.useRealTimers()
})

describe('useLatestRequest', () => {
  it('aborts the previous request when a new one starts', () => {
    const scope = effectScope()
    const requests = scope.run(() => useLatestRequest())
    const first = requests?.start()
    const second = requests?.start()
    expect(first?.aborted).toBe(true)
    expect(second?.aborted).toBe(false)
    requests?.cancel()
    expect(second?.aborted).toBe(true)
  })

  it('aborts the last request when its scope ends', () => {
    const scope = effectScope()
    const signal = scope.run(() => useLatestRequest().start())
    scope.stop()
    expect(signal?.aborted).toBe(true)
  })

  it('works outside a component or store', () => {
    expect(useLatestRequest().start().aborted).toBe(false)
  })
})

describe('useDebounce', () => {
  it('runs only the last action, once input is quiet', () => {
    vi.useFakeTimers()
    const debounce = useDebounce(300)
    const done: string[] = []
    debounce.run(() => done.push('a'))
    vi.advanceTimersByTime(200)
    debounce.run(() => done.push('ab'))
    vi.advanceTimersByTime(299)
    expect(done).toEqual([])
    vi.advanceTimersByTime(1)
    expect(done).toEqual(['ab'])
  })

  it('runs nothing after cancel or when its scope ends', () => {
    vi.useFakeTimers()
    const scope = effectScope()
    const debounce = scope.run(() => useDebounce(300))
    const done: string[] = []
    debounce?.run(() => done.push('cancelled'))
    debounce?.cancel()
    debounce?.run(() => done.push('unmounted'))
    scope.stop()
    vi.advanceTimersByTime(1000)
    expect(done).toEqual([])
  })
})
