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
import systemFixture from '../../e2e/fixtures/system.json'
import type { Faction, FactionConflict, System } from '@/api/client'
import { factionPlans, generalAdvice, lockPlans, type Neighbour, rivalPlans, sidesOf } from './squadron'

type Presence = NonNullable<Faction['faction_presence']>[number]

const ME = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const RIVAL = 'bbbbbbbbbbbbbbbbbbbbbbbb'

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
    updated_at: '2026-12-26T00:00:00.000Z',
    ...extra,
  }
}

function faction(presences: Presence[], extra: Partial<Faction> = {}): Faction {
  const f: Faction = {
    _id: ME,
    name: 'Test Alliance',
    name_lower: 'test alliance',
    government: '$government_democracy;',
    allegiance: 'independent',
    faction_presence: presences,
    updated_at: '2026-12-26T00:00:00.000Z',
    ...extra,
  }
  return f
}

const NO_SIDES = sidesOf([], [])

function titles(f: Faction, side: 'supported' | 'enemy', sides = NO_SIDES) {
  return Object.fromEntries(factionPlans(f, side, sides).map((p) => [p.systemName, p.suggestions.map((s) => s.title)]))
}

function war(status: string, days = 1): FactionConflict {
  return {
    type: 'war',
    status,
    opponent_name: 'Rival Corp',
    opponent_name_lower: 'rival corp',
    opponent_faction_id: RIVAL,
    station_id: null,
    stake: 'Big Port',
    stake_lower: 'big port',
    days_won: days,
  }
}

describe('factionPlans for a supported faction', () => {
  it('puts an active war first, with its score and stake, and combat only', () => {
    const f = faction([
      presence('Calm', 0.3),
      presence('Fight', 0.2, {
        active_states: [{ state: 'war' }],
        conflicts: [war('active', 2)],
        system_details: {
          ...(systemFixture.docs[0] as unknown as System),
          conflicts: [
            {
              type: 'war',
              status: 'active',
              faction1: {
                faction_id: ME,
                name: 'Test Alliance',
                name_lower: 'test alliance',
                station_id: null,
                stake: '',
                stake_lower: '',
                days_won: 2,
              },
              faction2: {
                faction_id: RIVAL,
                name: 'Rival Corp',
                name_lower: 'rival corp',
                station_id: null,
                stake: 'Big Port',
                stake_lower: 'big port',
                days_won: 1,
              },
            },
          ],
        },
      }),
    ])
    const plans = factionPlans(f, 'supported', NO_SIDES)
    expect(plans.map((p) => [p.systemName, p.urgency])).toEqual([
      ['Fight', 'urgent'],
      ['Calm', 'routine'],
    ])
    const [first] = plans[0]!.suggestions
    expect(first!.title).toBe('Win the war against Rival Corp (days won 2–1)')
    expect(first!.actions).toContain('At stake: Big Port.')
    expect(first!.actions.join(' ')).toMatch(/Only combat counts/)
    expect(titles(f, 'supported').Calm).toEqual(['Build its influence'])
  })

  it('says when both sides of a conflict are supported', () => {
    const f = faction([presence('Fight', 0.2, { conflicts: [war('pending')] })])
    const [plan] = factionPlans(f, 'supported', sidesOf([{ id: ME }, { id: RIVAL }], []))
    expect(plan!.suggestions[0]!.title).toBe('Get ready: a war against Rival Corp is pending')
    expect(plan!.suggestions[0]!.actions[0]).toMatch(/a faction you support too/)
  })

  it('defends against Retreat, but not for a native faction', () => {
    expect(titles(faction([presence('Edge', 0.02)]), 'supported').Edge?.[0]).toBe('Lift it away from Retreat (2.0%)')
    expect(titles(faction([presence('Edge', 0.04)]), 'supported').Edge?.[0]).toBe('Lift it away from Retreat (4.0%)')
    expect(
      titles(faction([presence('Edge', 0.03, { active_states: [{ state: 'retreat' }] })]), 'supported').Edge?.[0],
    ).toBe('Keep it here: in Retreat at 3.0%')
    // Named after the system: native, so never retreated
    expect(titles(faction([presence('Test', 0.02)], { name: 'Test Alliance' }), 'supported').Test).toEqual([
      'Build its influence',
    ])
  })

  it('gives state help and notes being ready to expand', () => {
    const f = faction([presence('Rich', 0.8, { active_states: [{ state: 'boom' }] })])
    expect(titles(f, 'supported').Rich).toEqual([
      'Make the most of its state: Boom',
      'Over 75% (80.0%): ready to expand',
      'Build its influence',
    ])
  })

  it('never suggests harm', () => {
    const f = faction([
      presence('Edge', 0.02, { active_states: [{ state: 'boom' }] }),
      presence('Fight', 0.2, { conflicts: [war('active')] }),
    ])
    const text = factionPlans(f, 'supported', NO_SIDES)
      .flatMap((p) => p.suggestions.flatMap((s) => [s.title, ...s.actions]))
      .join(' ')
    expect(text).not.toMatch(/murder|at a loss|black market|Fail or abandon/i)
  })
})

describe('generalAdvice', () => {
  it('lists the Law & Disorder actions once, and warns against black markets for a Criminal faction', () => {
    const lawful = generalAdvice('enemy', '$government_democracy;').actions
    expect(lawful).toContainEqual(expect.stringMatching(/^Sell illegal and stolen goods at the black markets/))
    const criminal = generalAdvice('enemy', '$government_anarchy;').actions
    expect(criminal.join(' ')).toMatch(/illegal goods help a Criminal faction/)
    expect(criminal).not.toContainEqual(expect.stringMatching(/^Sell illegal and stolen goods at the black markets/))
  })

  it('never suggests harm for a supported faction', () => {
    expect(generalAdvice('supported', undefined).actions.join(' ')).not.toMatch(/murder|at a loss|black market/i)
  })
})

describe('factionPlans for an enemy faction', () => {
  it('pushes a retreating or weak faction out with Law & Disorder actions', () => {
    const f = faction([
      presence('Out', 0.02, { pending_states: [{ state: 'retreat', trend: 0 }] }),
      presence('Low', 0.04),
    ])
    const plans = factionPlans(f, 'enemy', NO_SIDES)
    expect(plans.map((p) => [p.systemName, p.urgency, p.suggestions[0]!.title])).toEqual([
      ['Out', 'urgent', 'Push it out: in Retreat at 2.0%'],
      ['Low', 'soon', 'Close to Retreat (4.0%): drive it under 2.5%'],
    ])
    expect(plans[0]!.suggestions[0]!.actions.join(' ')).toMatch(/sixth active day/)
    expect(plans[0]!.suggestions[0]!.actions).toContain('Use the Law & Disorder actions listed above.')
  })

  it('helps its opponent in a conflict, naming a supported opponent', () => {
    const f = faction([presence('Fight', 0.3, { conflicts: [war('active')] })])
    const [plan] = factionPlans(f, 'enemy', sidesOf([{ id: RIVAL }], [{ id: ME }]))
    expect(plan!.suggestions[0]!.title).toBe('Help your faction Rival Corp win the war (1 day won)')
  })

  it('knows a native faction can’t be retreated', () => {
    const f = faction([presence('Test', 0.03)], { name: 'Test Alliance' })
    expect(titles(f, 'enemy').Test).toEqual(['Native here: it can’t be retreated', 'Bring its influence down'])
  })

  it('leaves out systems it has left', () => {
    expect(factionPlans(faction([presence('Gone', 0)]), 'enemy', NO_SIDES)).toEqual([])
  })
})

function n(id: string, influence: number, extra: Partial<Neighbour> = {}): Neighbour {
  return { id, name: id, influence, controlling: false, busy: false, government: '$government_democracy;', ...extra }
}

describe('lockPlans', () => {
  it('pairs an enemy with factions within 5 points that could fight it, closest first', () => {
    const rows = [n('E', 0.3, { controlling: true }), n('A', 0.27), n('B', 0.34), n('Far', 0.2), n('Small', 0.05)]
    const plans = lockPlans('E', rows, sidesOf([], [{ id: 'E' }]))
    expect(plans.map((p) => p.partner.id)).toEqual(['A', 'B'])
    expect(plans[0]!.text).toBe(
      'With A: bring E (30.0%) down and lift A (27.0%) up until they meet. An election between them locks E’s influence for 4 to 7 days, and the loser drops about 1.5%.',
    )
  })

  it('needs an asset on one side, and nobody in or just out of a conflict', () => {
    expect(lockPlans('E', [n('E', 0.3), n('A', 0.28)], NO_SIDES)).toEqual([])
    expect(lockPlans('E', [n('E', 0.3, { assets: 1 }), n('A', 0.28, { busy: true })], NO_SIDES)).toEqual([])
    expect(lockPlans('E', [n('E', 0.3, { assets: 1, busy: true }), n('A', 0.28)], NO_SIDES)).toEqual([])
  })

  it('never reduces a supported faction or lifts an enemy', () => {
    const sides = sidesOf([{ id: 'S' }], [{ id: 'E' }, { id: 'E2' }])
    // Supported above the enemy: reducing it is out, and lifting the enemy too
    expect(lockPlans('E', [n('E', 0.3, { assets: 1 }), n('S', 0.33)], sides)).toEqual([])
    // Supported below: lift it into the enemy
    const [up] = lockPlans('E', [n('E', 0.3, { assets: 1 }), n('S', 0.27)], sides)
    expect(up!.text).toMatch(/^With your faction S: bring E \(30\.0%\) down and lift S \(27\.0%\) up/)
    // Another enemy below: only bring the upper one down
    const [both] = lockPlans('E', [n('E', 0.3, { assets: 1 }), n('E2', 0.27)], sides)
    expect(both!.text).toMatch(/^With your enemy E2: bring E \(30\.0%\) down until they meet\. /)
  })

  it('says a war for factions of different ethos', () => {
    const [plan] = lockPlans(
      'E',
      [n('E', 0.3, { assets: 1 }), n('A', 0.28, { government: '$government_corporate;' })],
      NO_SIDES,
    )
    expect(plan!.text).toMatch(/A war between them/)
  })
})

describe('rivalPlans', () => {
  it('sees an enemy within 2 points as an opportunity, another supported faction as a risk', () => {
    const sides = sidesOf([{ id: 'S' }, { id: 'S2' }], [{ id: 'E' }])
    const plans = rivalPlans('S', [n('S', 0.3, { assets: 1 }), n('E', 0.31), n('S2', 0.29), n('Far', 0.25)], sides)
    expect(plans.map((p) => [p.rival.id, p.rivalSide])).toEqual([
      ['E', 'enemy'],
      ['S2', 'supported'],
    ])
    expect(plans[0]!.text).toMatch(/on your enemy list.*S gains about 1\.5%/)
    expect(plans[1]!.text).toMatch(/Lift one clear of the other/)
  })
})
