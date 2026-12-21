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
import type { ExpansionTarget, ExpansionTargets } from '@/api/client'
import { likelySummary, targetNotes } from './expansion'

function result(likely: Partial<ExpansionTarget> | null, targets: ExpansionTarget[] = []): ExpansionTargets {
  return {
    system: { _id: 's0', name: 'Wolf 629' },
    faction: { _id: 'f0', name: 'The Dark Wheel' },
    range: 20,
    extendedRange: 30,
    likely: likely && target(likely),
    targets,
  }
}

function target(t: Partial<ExpansionTarget>): ExpansionTarget {
  return {
    _id: 's1',
    name: "Veren's Stop",
    distance: 16.83,
    factions: 3,
    invasion: false,
    retreated: false,
    extended: false,
    ...t,
  }
}

describe('likelySummary', () => {
  it('names the most likely target with its distance and factions', () => {
    expect(likelySummary(result({}))).toBe(
      "If The Dark Wheel expands from Wolf 629, the most likely target is Veren's Stop (16.83 ly, 3 factions).",
    )
  })
  it('says when it is an invasion, a retreat or only after a misfire', () => {
    expect(likelySummary(result({ invasion: true, factions: 7, retreated: true, extended: true }))).toBe(
      "If The Dark Wheel expands from Wolf 629, the most likely target is an invasion of Veren's Stop (16.83 ly, 7 factions, The Dark Wheel retreated from it before, only after a misfire, since nothing is within 20 ly).",
    )
  })
  it('says when the expansion would fail', () => {
    expect(likelySummary(result(null))).toBe(
      "No populated system within 30 ly that The Dark Wheel isn't already in: an expansion from Wolf 629 would fail.",
    )
  })
})

describe('targetNotes', () => {
  it('lists what sets a target apart', () => {
    expect(targetNotes(target({}))).toBe('')
    expect(targetNotes(target({ invasion: true, retreated: true, extended: true }))).toBe(
      'Invasion, Retreated before, After a misfire',
    )
  })
})
