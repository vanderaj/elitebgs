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
import type { Faction } from '@/api/client'
import { factionPlans, generalAdvice, sidesOf } from '@/utils/squadron'
import data from './bgs.json'
import {
  type Catalogue,
  catalogueProblems,
  type Fact,
  fill,
  parseCatalogue,
  render,
  type Strategy,
  type Urgency,
} from './catalogue'

// A copy of the shipped catalogue to change in a test
function copy(): Catalogue {
  return structuredClone(parseCatalogue(data))
}

describe('the shipped catalogue (bgs.json)', () => {
  it('has no problems', () => {
    expect(catalogueProblems(data)).toEqual([])
  })

  it('credits its source', () => {
    expect(parseCatalogue(data).source.url).toBe('https://sinc.science/bgsguide.pdf')
  })
})

describe('catalogueProblems', () => {
  it('names each mistake and where it is', () => {
    const c = copy()
    c.situations.enemy.reduce.urgency = 'whenever' as unknown as Urgency
    ;(c.situations.enemy as Record<string, Strategy>)['made-up'] = c.situations.enemy.reduce
    delete (c.situations.supported as Partial<Record<string, Strategy>>).build
    c.states.supported.boom!.title = 'Boom in {sytem}'
    c.general.enemy.actions.push({ text: 'Hide', if: ['sunny' as unknown as Fact] })
    c.thresholds.lockRange = 5
    c.system.lock = ''
    expect(catalogueProblems(c)).toEqual([
      'thresholds.lockRange: must be a fraction between 0 and 1',
      'situations.supported.build: missing',
      'states.supported.boom.title: unknown placeholder {sytem}',
      'general.enemy.actions[7].if: must be a list of criminal, native, controls, opponentSupported, opponentEnemy',
      'situations.enemy.reduce.urgency: must be one of urgent, soon, routine',
      'situations.enemy.made-up: not a situation the engine knows (conflict-active, conflict-pending, retreat-active, retreat-near, native-low, reduce)',
      'system.lock: must be text',
    ])
    expect(() => parseCatalogue(c)).toThrow(/Squadron strategy catalogue: thresholds.lockRange/)
  })
})

describe('render', () => {
  const strategy = {
    urgency: 'soon' as const,
    title: 'Help {faction}',
    actions: [
      'Always',
      { text: 'Only when it controls', if: ['controls' as const] },
      { text: 'Not for criminals', unless: ['criminal' as const] },
      '{conflictActions}',
      '{stake}',
    ],
  }

  it('fills placeholders, keeps the lines whose conditions hold, and expands a list placeholder', () => {
    const vars = { faction: 'Alpha', conflictActions: ['Fight', 'Win'], stake: '' }
    expect(render(strategy, vars, new Set(['controls']))).toEqual({
      urgency: 'soon',
      title: 'Help Alpha',
      actions: ['Always', 'Only when it controls', 'Not for criminals', 'Fight', 'Win'],
    })
    expect(render(strategy, vars, new Set(['criminal'])).actions).toEqual(['Always', 'Fight', 'Win'])
  })

  it('fills a missing value with nothing', () => {
    expect(fill('{faction} at {influence}', { faction: 'Alpha' })).toBe('Alpha at ')
  })
})

describe('editing the catalogue changes the plans, with no code change', () => {
  const f: Faction = {
    _id: 'aaaaaaaaaaaaaaaaaaaaaaaa',
    name: 'Alpha',
    name_lower: 'alpha',
    government: '$government_democracy;',
    allegiance: 'independent',
    updated_at: '2026-12-26T00:00:00.000Z',
    faction_presence: [
      {
        system_name: 'Sol',
        system_name_lower: 'sol',
        system_id: 'bbbbbbbbbbbbbbbbbbbbbbbb',
        state: 'none',
        influence: 0.04,
        happiness: 'none',
        active_states: [{ state: 'outbreak' }],
        pending_states: [],
        recovering_states: [],
        conflicts: [],
        updated_at: '2026-12-26T00:00:00.000Z',
      },
    ],
  }
  const sides = sidesOf([], [])

  it('takes a new state strategy, a new threshold and new words', () => {
    const c = copy()
    c.states.enemy.outbreak = { urgency: 'soon', title: 'Spread the {state}', actions: ['Skip its outbreak missions.'] }
    c.thresholds.retreatWatch = 0.03
    c.general.supported.title = 'Ways to help'
    const catalogue = parseCatalogue(c)
    const [plan] = factionPlans(f, 'enemy', sides, { catalogue, stateName: () => 'Outbreak' })
    // 4% is no longer close to Retreat
    expect(plan!.suggestions.map((s) => s.title)).toEqual(['Spread the Outbreak', 'Bring its influence down'])
    expect(generalAdvice('supported', undefined, { catalogue }).title).toBe('Ways to help')
  })
})
