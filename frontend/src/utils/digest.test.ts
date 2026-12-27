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
import type { Faction, System } from '@/api/client'
import { factionObservations, systemObservations, tickDigest } from './digest'

const TICK = '2026-12-21T18:00:00.000Z'
const BEFORE = '2026-12-21T10:00:00.000Z'
const AFTER = '2026-12-21T20:00:00.000Z'
const STALE = '2026-12-20T20:00:00.000Z'

// Minimal records, shaped as the API sends them; only the fields the digest reads are filled in
function presence(system: string, influence: number, updated_at: string, extra: object = {}) {
  return {
    system_id: `id-${system}`,
    system_name: system,
    system_name_lower: system.toLowerCase(),
    state: 'none',
    influence,
    happiness: '',
    active_states: [],
    pending_states: [],
    recovering_states: [],
    conflicts: [],
    updated_at,
    ...extra,
  }
}

function entry(system: string, influence: number, updated_at: string, pending: string[] = []) {
  return {
    _id: `h-${system}-${updated_at}`,
    system_id: `id-${system}`,
    system: system,
    system_lower: system.toLowerCase(),
    updated_at,
    updated_by: 'EDDN',
    state: 'none',
    influence,
    happiness: '',
    active_states: [],
    pending_states: pending.map((state) => ({ state, trend: 0 })),
    recovering_states: [],
    conflicts: [],
  }
}

const FACTION = {
  _id: 'f1',
  name: 'Alpha Union',
  faction_presence: [
    // Up 2 points since the tick, with a new pending Boom
    presence('Sol', 0.32, AFTER, {
      pending_states: [
        { state: 'boom', trend: 0 },
        { state: 'war', trend: 0 },
      ],
    }),
    // Down 1 point
    presence('Lave', 0.19, AFTER),
    // Not updated since the tick: not a move
    presence('Diso', 0.5, STALE),
    // Over 75% and not expanding: a warning
    presence('Leesti', 0.8, AFTER, {
      conflicts: [
        {
          type: 'war',
          status: 'active',
          opponent_name: 'Beta Corp',
          opponent_name_lower: 'beta corp',
          opponent_faction_id: 'f2',
          station_id: null,
          stake: 'Lee Port',
          stake_lower: 'lee port',
          days_won: 2,
        },
      ],
    }),
  ],
} as unknown as Faction

const HISTORY = [
  entry('Sol', 0.3, BEFORE, ['war']),
  entry('Sol', 0.25, '2026-12-20T10:00:00.000Z'),
  entry('Lave', 0.2, BEFORE),
  entry('Leesti', 0.8, BEFORE),
] as unknown as NonNullable<Faction['history']>

describe('tickDigest from a monitored faction', () => {
  const digest = tickDigest([factionObservations(FACTION, HISTORY, TICK)], TICK)

  it('lists influence moves since the tick, biggest fall first, leaving out unchanged systems (Leesti) and those not updated since', () => {
    expect(digest.moves.map((m) => [m.observation.system, m.points])).toEqual([
      ['Lave', -1],
      ['Sol', 2],
    ])
    expect([digest.updated, digest.total]).toEqual([3, 4])
  })

  it('lists pending states that were not pending before the tick', () => {
    expect(digest.newPending.map((p) => [p.observation.system, p.states.map((s) => s.state)])).toEqual([
      ['Sol', ['boom']],
    ])
  })

  it('lists conflicts with the days won it knows', () => {
    expect(digest.conflicts).toEqual([
      {
        systemId: 'id-Leesti',
        system: 'Leesti',
        type: 'war',
        status: 'active',
        stake: 'Lee Port',
        sides: [
          { id: 'f1', name: 'Alpha Union', daysWon: 2 },
          { id: 'f2', name: 'Beta Corp' },
        ],
      },
    ])
  })

  it('warns of Expansion, but never of a coup it cannot know about', () => {
    // Diso is at 50% and Leesti 80%: neither knows who controls the system
    expect(digest.warnings.map((w) => [w.observation.system, w.warning.kind])).toEqual([['Leesti', 'expansion']])
  })
})

describe('tickDigest with a monitored system', () => {
  function inSystem(id: string, name: string, influence: number, assets = 0) {
    return {
      faction_id: id,
      name,
      name_lower: name.toLowerCase(),
      assets,
      faction_details: { faction_presence: presence('Leesti', influence, AFTER) },
    }
  }
  const SYSTEM = {
    _id: 'id-Leesti',
    name: 'Leesti',
    controlling_minor_faction_id: 'f3',
    factions: [
      inSystem('f1', 'Alpha Union', 0.8),
      inSystem('f2', 'Beta Corp', 0.12),
      inSystem('f3', 'Gamma Ltd', 0.08),
      inSystem('f4', 'Delta Co', 0.09),
      // Close, but neither owns an asset: no conflict when one crosses the other
      inSystem('f5', 'Epsilon Group', 0.3),
      inSystem('f6', 'Zeta Partners', 0.29),
      // Close, and one owns a station
      inSystem('f7', 'Eta Industries', 0.2, 1),
      inSystem('f8', 'Theta Front', 0.19),
    ],
    conflicts: [
      {
        type: 'war',
        status: 'active',
        faction1: {
          faction_id: 'f1',
          name: 'Alpha Union',
          name_lower: 'alpha union',
          station_id: null,
          stake: 'Lee Port',
          stake_lower: 'lee port',
          days_won: 2,
        },
        faction2: {
          faction_id: 'f2',
          name: 'Beta Corp',
          name_lower: 'beta corp',
          station_id: null,
          stake: '',
          stake_lower: '',
          days_won: 1,
        },
      },
    ],
    faction_history: [
      { faction_id: 'f2', faction_name: 'Beta Corp', updated_at: BEFORE, influence: 0.1, pending_states: [] },
    ],
  } as unknown as System

  it('knows both sides of a conflict, and keeps one copy when the faction is monitored too', () => {
    const digest = tickDigest([factionObservations(FACTION, HISTORY, TICK), systemObservations(SYSTEM, TICK)], TICK)
    expect(digest.conflicts).toHaveLength(1)
    expect(digest.conflicts[0]!.sides.map((s) => s.daysWon)).toEqual([2, 1])
    // Alpha in Leesti once, from the system's records; Leesti counted once among the systems
    expect(
      digest.warnings.filter((w) => w.observation.faction === 'Alpha Union' && w.observation.system === 'Leesti'),
    ).toHaveLength(2)
    expect(digest.total).toBe(4)
  })

  it('warns of a coup, and of conflicts where one side owns an asset, once the whole system is known', () => {
    const digest = tickDigest([systemObservations(SYSTEM, TICK)], TICK)
    expect(digest.warnings.map((w) => [w.observation.faction, w.warning.kind])).toEqual([
      ['Alpha Union', 'expansion'],
      ['Alpha Union', 'coup'],
      ['Gamma Ltd', 'conflict'],
      ['Delta Co', 'conflict'],
      ['Eta Industries', 'conflict'],
      ['Theta Front', 'conflict'],
    ])
    expect(digest.moves.map((m) => [m.observation.faction, m.points])).toEqual([['Beta Corp', 2]])
  })
})
