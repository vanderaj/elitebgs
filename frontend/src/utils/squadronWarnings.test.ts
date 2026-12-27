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
import { daysSince, groupWarnings, retreatSince, squadronWarnings } from './squadronWarnings'

type Presence = NonNullable<Faction['faction_presence']>[number]
type Entry = NonNullable<System['faction_history']>[number]

function presence(system: string, influence: number, extra: Partial<Presence> = {}): Presence {
  return {
    system_name: system,
    system_name_lower: system.toLowerCase(),
    system_id: system.padEnd(24, '0').slice(0, 24),
    state: 'none',
    influence,
    happiness: 'none',
    active_states: [],
    pending_states: [],
    recovering_states: [],
    conflicts: [],
    updated_at: '2026-12-28T00:00:00.000Z',
    ...extra,
  }
}

function faction(id: string, name: string, presences: Presence[]): Faction {
  const f: Faction = {
    _id: id,
    name,
    name_lower: name.toLowerCase(),
    government: '$government_democracy;',
    allegiance: 'independent',
    faction_presence: presences,
    updated_at: '2026-12-28T00:00:00.000Z',
  }
  return f
}

const A = 'a'.repeat(24)
const B = 'b'.repeat(24)

describe('squadronWarnings', () => {
  it('warns of Retreat, a pending Retreat and influence under 5%, most pressing first', () => {
    const found = squadronWarnings([
      {
        role: 'primary',
        faction: faction(A, 'Our Union', [presence('Safe', 0.3), presence('Low', 0.04), presence('Calm', 0.05)]),
      },
      {
        role: 'enemy',
        faction: faction(B, 'Their League', [
          presence('Going', 0.02, { active_states: [{ state: 'retreat' }] }),
          presence('Soon', 0.06, { pending_states: [{ state: 'retreat', trend: 0 }] }),
          presence('Gone', 0),
        ]),
      },
    ])
    expect(found.map((w) => [w.faction, w.system, w.kind, w.status, w.role])).toEqual([
      ['Their League', 'Going', 'retreat', 'active', 'enemy'],
      ['Their League', 'Soon', 'retreat', 'pending', 'enemy'],
      ['Our Union', 'Low', 'retreat', 'risk', 'primary'],
    ])
  })

  it('leaves out a native faction, which Retreat cannot force out', () => {
    expect(
      squadronWarnings([{ role: 'enemy', faction: faction(B, 'Lave Crimson Bridge', [presence('Lave', 0.01)]) }]),
    ).toEqual([])
  })

  it('follows the catalogue threshold it is given', () => {
    const f = faction(A, 'Our Union', [presence('Low', 0.04)])
    expect(squadronWarnings([{ role: 'supported', faction: f }], { retreatWatch: 0.03, expansionWatch: 0.65 })).toEqual(
      [],
    )
  })
})

describe('squadronWarnings for Expansion', () => {
  it('warns of an enemy in Expansion, with it pending or over 65%, biggest first, and never of a supported faction', () => {
    const found = squadronWarnings([
      {
        role: 'enemy',
        faction: faction(B, 'Their League', [
          presence('Grown', 0.5, { active_states: [{ state: 'expansion' }] }),
          presence('Next', 0.7, { pending_states: [{ state: 'expansion', trend: 0 }] }),
          presence('High', 0.66),
          presence('Higher', 0.72),
          presence('Fine', 0.65),
        ]),
      },
      { role: 'supported', faction: faction(A, 'Our Union', [presence('Big', 0.8)]) },
    ])
    expect(found.map((w) => [w.system, w.kind, w.status])).toEqual([
      ['Grown', 'expansion', 'active'],
      ['Next', 'expansion', 'pending'],
      ['Higher', 'expansion', 'risk'],
      ['High', 'expansion', 'risk'],
    ])
  })

  it('follows the catalogue threshold it is given', () => {
    const f = faction(B, 'Their League', [presence('High', 0.66)])
    expect(squadronWarnings([{ role: 'enemy', faction: f }], { retreatWatch: 0.05, expansionWatch: 0.7 })).toEqual([])
  })
})

describe('groupWarnings', () => {
  it('collapses four or more systems sharing a warning, but keeps Retreats under way and systems over 65% apart', () => {
    const expanding = Array.from({ length: 5 }, (_, i) =>
      presence(`Wide ${i + 1}`, 0.1 + i / 100, { active_states: [{ state: 'expansion' }] }),
    )
    const retreating = Array.from({ length: 4 }, (_, i) =>
      presence(`Going ${i + 1}`, 0.01, { active_states: [{ state: 'retreat' }] }),
    )
    const high = Array.from({ length: 4 }, (_, i) => presence(`High ${i + 1}`, 0.7 + i / 100))
    const few = [presence('Low 1', 0.03), presence('Low 2', 0.04)]
    const found = groupWarnings(
      squadronWarnings([
        { role: 'enemy', faction: faction(B, 'Their League', [...expanding, ...retreating, ...high, ...few]) },
      ]),
    )
    const lines = found.map((item) =>
      'group' in item ? `${item.group.kind} ${item.group.status} x${item.group.systems.length}` : item.single.system,
    )
    expect(lines).toEqual([
      'expansion active x5',
      'Going 1',
      'Going 2',
      'Going 3',
      'Going 4',
      'High 4',
      'High 3',
      'High 2',
      'High 1',
      'Low 1',
      'Low 2',
    ])
  })
})

function entry(time: string, retreat: boolean, factionId = A): Entry {
  return {
    faction_id: factionId,
    faction_name: 'Our Union',
    faction_name_lower: 'our union',
    updated_at: time,
    updated_by: 'EDDN',
    state: retreat ? 'retreat' : 'none',
    influence: 0.02,
    happiness: 'none',
    active_states: retreat ? [{ state: 'retreat' }] : [],
    pending_states: [],
    recovering_states: [],
    conflicts: [],
  } as unknown as Entry
}

describe('retreatSince', () => {
  it('finds when the current Retreat was first recorded', () => {
    const history = [
      entry('2026-12-20T10:00:00Z', false),
      entry('2026-12-24T10:00:00Z', true),
      entry('2026-12-26T10:00:00Z', true),
      entry('2026-12-27T10:00:00Z', true, B),
    ]
    expect(retreatSince(history, A)).toEqual({ since: '2026-12-24T10:00:00Z', atLeast: false })
    expect(daysSince('2026-12-24T10:00:00Z', Date.parse('2026-12-28T09:00:00Z'))).toBe(3)
  })

  it('says "at least" when the Retreat was on at the start of the history', () => {
    expect(retreatSince([entry('2026-12-25T10:00:00Z', true)], A)).toEqual({
      since: '2026-12-25T10:00:00Z',
      atLeast: true,
    })
  })

  it('knows nothing when the newest entry is not in Retreat', () => {
    expect(retreatSince([entry('2026-12-24T10:00:00Z', true), entry('2026-12-26T10:00:00Z', false)], A)).toBeNull()
    expect(retreatSince([], A)).toBeNull()
  })
})
