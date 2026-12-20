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
import { formatAgo, formatCount, formatDistance, formatInfluence, isSinceTick, trendOf } from './bgs'

describe('BGS formatting', () => {
  it('shows influence as a percentage to two places', () => {
    expect(formatInfluence(0.727365)).toBe('72.74%')
    expect(formatInfluence(0)).toBe('0.00%')
  })

  it('groups large numbers', () => {
    expect(formatCount(7412624187)).toBe('7,412,624,187')
  })

  it('rounds distances to whole light seconds', () => {
    expect(formatDistance(1086.634897)).toBe('1,087 ls')
  })

  it('reads the sign of a trend', () => {
    expect([trendOf(1), trendOf(0), trendOf(-2)]).toEqual(['up', 'steady', 'down'])
  })

  it('says how long ago', () => {
    const now = Date.parse('2026-12-20T12:00:00Z')
    expect(formatAgo('2026-12-20T09:00:00Z', now)).toBe('3 hours ago')
    expect(formatAgo('2026-12-19T12:00:00Z', now)).toBe('yesterday')
    expect(formatAgo('2026-12-20T11:59:30Z', now)).toBe('just now')
  })

  it('knows whether data is from after the latest tick', () => {
    expect(isSinceTick('2026-12-20T09:00:00Z', '2026-12-19T17:54:00Z')).toBe(true)
    expect(isSinceTick('2026-12-19T09:00:00Z', '2026-12-19T17:54:00Z')).toBe(false)
    expect(isSinceTick('2026-12-19T09:00:00Z', undefined)).toBeUndefined()
  })
})
