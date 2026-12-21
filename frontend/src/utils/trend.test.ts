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
import { describeChange, tickChanges } from './trend'

const TICK = '2026-12-20T16:00:00.000Z'
const presence = [
  { system_id: 'up', influence: 0.25, updated_at: '2026-12-20T18:00:00Z' },
  { system_id: 'down', influence: 0.1, updated_at: '2026-12-20T17:00:00Z' },
  { system_id: 'stale', influence: 0.4, updated_at: '2026-12-20T10:00:00Z' },
  { system_id: 'new', influence: 0.05, updated_at: '2026-12-20T19:00:00Z' },
]
const history = [
  { system_id: 'up', influence: 0.2, updated_at: '2026-12-19T12:00:00Z' },
  { system_id: 'up', influence: 0.238, updated_at: '2026-12-20T09:00:00Z' },
  { system_id: 'down', influence: 0.115, updated_at: '2026-12-20T15:59:00Z' },
  // After the tick: not the value before it
  { system_id: 'down', influence: 0.5, updated_at: '2026-12-20T16:30:00Z' },
  { system_id: 'stale', influence: 0.39, updated_at: '2026-12-19T10:00:00Z' },
]

describe('tickChanges', () => {
  it('compares the current influence with the last value before the tick, in points', () => {
    const changes = tickChanges(presence, history, TICK)
    expect(changes.get('up')).toEqual({ kind: 'change', points: 1.2 })
    expect(changes.get('down')).toEqual({ kind: 'change', points: -1.5 })
    expect(changes.get('stale')).toEqual({ kind: 'stale' })
    expect(changes.get('new')).toEqual({ kind: 'unknown' })
  })

  it('knows nothing without a tick', () => {
    expect(tickChanges(presence, history, undefined).get('up')).toEqual({ kind: 'unknown' })
  })
})

describe('describeChange', () => {
  it('says the change in words', () => {
    expect(describeChange({ kind: 'change', points: 1.2 })).toBe('up 1.20 points')
    expect(describeChange({ kind: 'change', points: -0.5 })).toBe('down 0.50 points')
    expect(describeChange({ kind: 'change', points: 0 })).toBe('no change')
    expect(describeChange({ kind: 'stale' })).toBe('not updated since the tick')
    expect(describeChange({ kind: 'unknown' })).toBe('no earlier data')
    expect(describeChange(undefined)).toBe('no earlier data')
  })
})
