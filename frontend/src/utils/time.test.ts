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
import { formatLocalDateTime, formatUtcDateTime, formatUtcTime, toDateInput, utcDayRange } from './time'

describe('formatUtcTime', () => {
  it('shows game (UTC) time in 24-hour form', () => {
    expect(formatUtcTime('2026-12-19T14:05:31.000Z')).toBe('14:05')
    expect(formatUtcTime('2026-12-19T00:00:00.000Z')).toBe('00:00')
  })
})

describe('formatUtcDateTime', () => {
  it('shows the date and game time', () => {
    expect(formatUtcDateTime('2026-12-19T14:05:31.000Z')).toBe('19 Dec 2026, 14:05')
  })
})

describe('formatLocalDateTime', () => {
  it("uses the reader's time zone", () => {
    expect(formatLocalDateTime('2026-12-19T14:05:31.000Z', 'en-AU', 'Australia/Melbourne')).toContain('1:05')
    expect(formatLocalDateTime('2026-12-19T14:05:31.000Z', 'en-AU', 'Australia/Melbourne')).toContain('20 Dec 2026')
  })
})

describe('toDateInput', () => {
  it('gives the UTC calendar date', () => {
    expect(toDateInput(Date.parse('2026-12-19T23:59:59Z'))).toBe('2026-12-19')
  })
})

describe('utcDayRange', () => {
  const now = Date.parse('2026-12-20T12:00:00Z')

  it('covers both days whole', () => {
    expect(utcDayRange('2026-12-01', '2026-12-02', now)).toEqual({
      timeMin: Date.parse('2026-12-01T00:00:00Z'),
      timeMax: Date.parse('2026-12-02T23:59:59.999Z'),
    })
  })

  it('swaps dates given in the wrong order', () => {
    expect(utcDayRange('2026-12-02', '2026-12-01', now)).toEqual(utcDayRange('2026-12-01', '2026-12-02', now))
  })

  it('stops at now', () => {
    expect(utcDayRange('2026-12-19', '2026-12-20', now).timeMax).toBe(now)
  })
})
