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
import { STATE_CATEGORIES, categoryOrder, hasStatesOfKinds, stateCategory, statesKey } from './stateCategories'

describe('state categories', () => {
  it('groups states as the BGS does', () => {
    const groups = Object.fromEntries(STATE_CATEGORIES.map((c) => [c.key, [] as string[]]))
    for (const state of [
      'war',
      'civilwar',
      'election',
      'expansion',
      'retreat',
      'boom',
      'bust',
      'investment',
      'famine',
      'civilliberty',
      'civilunrest',
      'lockdown',
      'pirateattack',
      'terrorism',
      'outbreak',
      'blight',
      'drought',
      'infrastructurefailure',
      'naturaldisaster',
      'publicholiday',
      'coldwar',
      'tradewar',
      'revolution',
      'technologicalleap',
      'historicevent',
      'colonisation',
    ]) {
      groups[stateCategory(state).key]!.push(state)
    }
    expect(groups).toEqual({
      conflict: ['war', 'civilwar', 'election'],
      influence: ['expansion', 'retreat'],
      economic: ['boom', 'bust', 'investment', 'famine'],
      security: ['civilliberty', 'civilunrest', 'lockdown', 'pirateattack', 'terrorism'],
      events: ['outbreak', 'blight', 'drought', 'infrastructurefailure', 'naturaldisaster', 'publicholiday'],
      other: ['coldwar', 'tradewar', 'revolution', 'technologicalleap', 'historicevent', 'colonisation'],
    })
  })

  it('treats a state new to the site as Other, and orders by category', () => {
    expect(stateCategory('somethingnew').label).toBe('Other')
    expect(categoryOrder('war')).toBeLessThan(categoryOrder('boom'))
    expect(categoryOrder('boom')).toBeLessThan(categoryOrder('coldwar'))
  })
})

describe('hasStatesOfKinds', () => {
  const states = [{ state: 'boom' }, { state: 'lockdown' }, { state: 'election' }]

  it('needs a state of every kind asked for', () => {
    expect(hasStatesOfKinds(states, ['economic', 'security'])).toBe(true)
    expect(hasStatesOfKinds(states, ['economic', 'events'])).toBe(false)
    expect(hasStatesOfKinds([{ state: 'boom' }], ['economic', 'security'])).toBe(false)
  })

  it('matches anything when no kind is asked for, and nothing without states otherwise', () => {
    expect(hasStatesOfKinds([], [])).toBe(true)
    expect(hasStatesOfKinds([], ['conflict'])).toBe(false)
  })
})

describe('statesKey', () => {
  it('sorts rows with the same states together, by kind, and rows with none last', () => {
    const rows = [
      [{ state: 'lockdown' }],
      [],
      [{ state: 'boom' }, { state: 'war' }],
      [{ state: 'war' }, { state: 'boom' }],
      [{ state: 'boom' }],
    ]
    const sorted = [...rows].sort((a, b) => statesKey(a).localeCompare(statesKey(b)))
    expect(sorted).toEqual([
      [{ state: 'boom' }, { state: 'war' }],
      [{ state: 'war' }, { state: 'boom' }],
      [{ state: 'boom' }],
      [{ state: 'lockdown' }],
      [],
    ])
  })
})
