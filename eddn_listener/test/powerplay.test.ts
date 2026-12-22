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

// PowerPlay values from jump messages: what is stored, what clears them, and what is dropped

import { describe, expect, it } from 'vitest'

import { jumpMessageSchema } from '../src/eddn/messages.ts'
import { powerplayOf } from '../src/journal/systems.ts'

const TIME = new Date('2026-12-20T10:00:00Z')

const BASE = {
  event: 'FSDJump',
  timestamp: TIME.toISOString(),
  StarSystem: 'Nut',
  SystemAddress: 1,
  StarPos: [0, 0, 0],
  SystemFaction: { Name: 'Nut Gold Partners' },
  SystemSecurity: '$SYSTEM_SECURITY_medium;',
  SystemAllegiance: 'Independent',
  SystemEconomy: '$economy_Industrial;',
  SystemGovernment: '$government_Corporate;',
  Factions: [],
}

describe('PowerPlay in jump messages', () => {
  it('stores a controlled system’s power, state and totals', () => {
    const message = jumpMessageSchema.parse({
      ...BASE,
      ControllingPower: 'Edmund Mahon',
      Powers: ['Edmund Mahon', 'Aisling Duval'],
      PowerplayState: 'Stronghold',
      PowerplayStateControlProgress: 0.539193,
      PowerplayStateReinforcement: 1849,
      PowerplayStateUndermining: 75656,
    })
    expect(powerplayOf(message, TIME)).toEqual({
      controlling_power: 'Edmund Mahon',
      powers: ['Edmund Mahon', 'Aisling Duval'],
      powerplay_state: 'Stronghold',
      powerplay_control_progress: 0.539193,
      powerplay_reinforcement: 1849,
      powerplay_undermining: 75656,
      powerplay_conflict_progress: [],
      powerplay_updated_at: TIME,
    })
  })

  it('stores each power’s acquisition progress in an unoccupied system', () => {
    const message = jumpMessageSchema.parse({
      ...BASE,
      Powers: ['Denton Patreus', 'Li Yong-Rui'],
      PowerplayState: 'Unoccupied',
      PowerplayConflictProgress: [
        { Power: 'Denton Patreus', ConflictProgress: 0.195633 },
        { Power: 'Li Yong-Rui', ConflictProgress: 0.133917 },
      ],
    })
    expect(powerplayOf(message, TIME)).toMatchObject({
      controlling_power: null,
      powerplay_state: 'Unoccupied',
      powerplay_conflict_progress: [
        { power: 'Denton Patreus', progress: 0.195633 },
        { power: 'Li Yong-Rui', progress: 0.133917 },
      ],
    })
  })

  it('clears every value for a system outside PowerPlay', () => {
    expect(powerplayOf(jumpMessageSchema.parse(BASE), TIME)).toEqual({
      controlling_power: null,
      powers: [],
      powerplay_state: null,
      powerplay_control_progress: null,
      powerplay_reinforcement: null,
      powerplay_undermining: null,
      powerplay_conflict_progress: [],
      powerplay_updated_at: TIME,
    })
  })

  it('drops unusable PowerPlay values without turning the message away', () => {
    const parsed = jumpMessageSchema.safeParse({
      ...BASE,
      ControllingPower: 42,
      Powers: 'Edmund Mahon',
      PowerplayStateReinforcement: -5,
      PowerplayStateUndermining: 1.5,
      PowerplayConflictProgress: [{ Power: 'Yuri Grom', ConflictProgress: 'lots' }],
      PowerplayState: 'Fortified',
    })
    expect(parsed.success).toBe(true)
    expect(parsed.data).toMatchObject({ StarSystem: 'Nut', PowerplayState: 'Fortified' })
    expect(parsed.data).not.toHaveProperty('ControllingPower', 42)
    expect(parsed.data?.Powers).toBeUndefined()
    expect(parsed.data?.PowerplayStateReinforcement).toBeUndefined()
    expect(parsed.data?.PowerplayStateUndermining).toBeUndefined()
    expect(parsed.data?.PowerplayConflictProgress).toBeUndefined()
  })
})
