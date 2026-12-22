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
import type { SystemPowerplay } from '@/api/client'
import {
  beforeCycle,
  beforeThisCycle,
  CONTROL_ORDER,
  cycleStart,
  isPower,
  POWERS,
  powerplayDetails,
  powerplayStateName,
  powerplaySummary,
} from './powerplay'

function at(iso: string): number {
  return Date.parse(iso)
}

describe('cycleStart', () => {
  it('is the latest Thursday 07:00 UTC', () => {
    // Tuesday 22 Dec 2026: back to Thursday 17 Dec
    expect(new Date(cycleStart(at('2026-12-22T12:00:00Z'))).toISOString()).toBe('2026-12-17T07:00:00.000Z')
    // Thursday 24 Dec, before and after 07:00
    expect(new Date(cycleStart(at('2026-12-24T06:59:59Z'))).toISOString()).toBe('2026-12-17T07:00:00.000Z')
    expect(new Date(cycleStart(at('2026-12-24T07:00:00Z'))).toISOString()).toBe('2026-12-24T07:00:00.000Z')
    // Wednesday, across a month end
    expect(new Date(cycleStart(at('2026-12-30T23:00:00Z'))).toISOString()).toBe('2026-12-24T07:00:00.000Z')
  })
})

const STRONGHOLD: SystemPowerplay = {
  controlling_power: 'Edmund Mahon',
  powers: ['Edmund Mahon'],
  state: 'stronghold',
  control_progress: 0.539193,
  reinforcement: 1849,
  undermining: 75656,
  conflict_progress: [],
  updated_at: '2026-12-19T20:57:25.000Z',
}

const CONTESTED: SystemPowerplay = {
  powers: ['Li Yong-Rui', 'Pranav Antal', 'Yuri Grom'],
  state: 'unoccupied',
  conflict_progress: [
    { power: 'Pranav Antal', progress: 0.31 },
    { power: 'Li Yong-Rui', progress: 0.352 },
    { power: 'Yuri Grom', progress: 0.05 },
  ],
  updated_at: '2026-12-21T10:00:00.000Z',
}

describe('a system’s PowerPlay in words', () => {
  it('names the controlling power and how firmly it holds the system', () => {
    expect(powerplaySummary(STRONGHOLD)).toBe('Edmund Mahon (Stronghold)')
    expect(powerplayDetails(STRONGHOLD, at('2026-12-22T12:00:00Z'))).toBe('Reinforcement 1,849, undermining 75,656')
  })

  it('calls an unoccupied system contested when two powers are past 30%, with their progress', () => {
    expect(powerplaySummary(CONTESTED)).toBe('Unoccupied, contested')
    expect(powerplaySummary({ ...CONTESTED, conflict_progress: CONTESTED.conflict_progress.slice(1) })).toBe(
      'Unoccupied',
    )
    expect(powerplayDetails(CONTESTED, at('2026-12-22T12:00:00Z'))).toBe(
      'Acquisition: Li Yong-Rui 35.20%, Pranav Antal 31.00%, Yuri Grom 5.00%',
    )
  })

  it('says None outside PowerPlay, and nothing without a report', () => {
    const outside: SystemPowerplay = { powers: [], conflict_progress: [], updated_at: '2026-12-21T10:00:00.000Z' }
    expect(powerplaySummary(outside)).toBe('None')
    expect(powerplayDetails(outside, at('2026-12-22T12:00:00Z'))).toBeUndefined()
    expect(powerplaySummary(undefined)).toBeUndefined()
    expect(powerplayStateName('newstate')).toBe('Newstate')
  })

  it('warns when the values are from before this week’s cycle', () => {
    expect(beforeThisCycle(STRONGHOLD, at('2026-12-24T08:00:00Z'))).toBe(true)
    expect(beforeThisCycle(STRONGHOLD, at('2026-12-22T08:00:00Z'))).toBe(false)
    expect(powerplayDetails(STRONGHOLD, at('2026-12-24T08:00:00Z'))).toBe(
      'Reinforcement 1,849, undermining 75,656\nReported before this week’s cycle began (Thursday 07:00 UTC)',
    )
  })
})

describe('the powers and the Boom lists', () => {
  it('knows the twelve powers, by name', () => {
    expect(POWERS).toHaveLength(12)
    expect(POWERS[0]).toBe('A. Lavigny-Duval')
    expect(isPower('Edmund Mahon')).toBe(true)
    expect(isPower('edmund mahon')).toBe(false)
    expect(isPower('toString')).toBe(false)
    expect(isPower(undefined)).toBe(false)
  })

  it('flags values from before the cycle', () => {
    const start = '2026-12-17T07:00:00.000Z'
    expect(beforeCycle('2026-12-17T06:59:59.000Z', start)).toBe(true)
    expect(beforeCycle('2026-12-17T07:00:00.000Z', start)).toBe(false)
    expect(beforeCycle(undefined, start)).toBe(false)
  })

  it('puts the easiest control to lose first', () => {
    const order = [...(['stronghold', 'exploited', 'fortified'] as const)].sort(
      (a, b) => CONTROL_ORDER[a] - CONTROL_ORDER[b],
    )
    expect(order).toEqual(['exploited', 'fortified', 'stronghold'])
  })
})
