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

import type { ExpansionTarget, ExpansionTargets } from '@/api/client'

// Words for the expansion targets panel, kept out of the component so they can be tested

/** What sets a target apart: an invasion, a past retreat, or only after a misfire. */
export function targetNotes(t: ExpansionTarget): string {
  return [t.invasion && 'Invasion', t.retreated && 'Retreated before', t.extended && 'After a misfire']
    .filter(Boolean)
    .join(', ')
}

function distance(t: ExpansionTarget) {
  return `${t.distance.toLocaleString('en-GB', { maximumFractionDigits: 2 })} ly`
}

/** One sentence naming the most likely target, or saying there is none. */
export function likelySummary(result: ExpansionTargets): string {
  const t = result.likely
  if (!t) {
    return `No populated system within ${result.extendedRange} ly that ${result.faction.name} isn't already in: an expansion from ${result.system.name} would fail.`
  }
  const what = t.invasion ? `an invasion of ${t.name}` : t.name
  const why = [
    distance(t),
    `${t.factions} ${t.factions === 1 ? 'faction' : 'factions'}`,
    t.retreated && `${result.faction.name} retreated from it before`,
    t.extended && `only after a misfire, since nothing is within ${result.range} ly`,
  ]
    .filter(Boolean)
    .join(', ')
  return `If ${result.faction.name} expands from ${result.system.name}, the most likely target is ${what} (${why}).`
}
