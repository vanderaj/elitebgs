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
import { STATE_CATEGORIES, stateCategory } from './stateCategories'
import { STATE_HINTS, stateHintText, stateHints } from './stateHints'

// The states the site sorts into kinds, and None: each needs hints
const KNOWN = [
  'none',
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
]

describe('state hints', () => {
  it('cover every state the site sorts into a kind, and None', () => {
    for (const state of KNOWN) expect(stateHints(state).length, state).toBeGreaterThan(0)
    // and nothing it doesn't know
    expect(Object.keys(STATE_HINTS).sort()).toEqual([...KNOWN].sort())
    for (const state of KNOWN.slice(1)) expect(stateCategory(state), state).not.toBe(STATE_CATEGORIES.at(-1))
  })

  it('are short enough for a tooltip: two lines at most, each under 80 characters', () => {
    for (const [state, hints] of Object.entries(STATE_HINTS)) {
      expect(hints.length, state).toBeLessThanOrEqual(2)
      for (const hint of hints) expect(`${hint.label}: ${hint.text}`.length, state).toBeLessThan(80)
    }
  })

  it('read as tooltip lines, and are absent for states new to the game', () => {
    expect(stateHintText('boom')).toBe(
      'Extend: profitable trade, economic missions, exploration data, donations\nEnd: trade at a loss, smuggling, missions against it',
    )
    expect(stateHintText('nosuchstate')).toBeUndefined()
    expect(stateHintText(undefined)).toBeUndefined()
  })
})
