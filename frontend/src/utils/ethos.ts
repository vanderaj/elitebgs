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

// Which kind of conflict two factions would fight, from their governments' ethos: factions of the
// same ethos hold an election, any other pair goes to war, and Criminal factions always go to
// war. The table follows Cmdr Purrfect's Complete BGS Guide (https://sinc.science/bgsguide.pdf). A
// Theocracy can have either an Autocrat or a Social ethos, and a few early player factions have
// more than one ethos; neither shows in the game's data. Civil wars (two factions sharing a home
// system) can't be told apart either, since EDDN doesn't report home systems; they work like wars.

export type Ethos = 'criminal' | 'autocrat' | 'corporate' | 'social'

export const ETHOS_LABEL: Readonly<Record<Ethos, string>> = {
  criminal: 'Criminal',
  autocrat: 'Autocrat',
  corporate: 'Corporate',
  social: 'Social',
}

// By the government's stored id (lower case, no spaces). Anarchy shows as Criminal since 4.5
const ETHOSES: Readonly<Record<string, readonly Ethos[]>> = {
  anarchy: ['criminal'],
  dictatorship: ['autocrat'],
  feudal: ['autocrat'],
  patronage: ['autocrat'],
  prisoncolony: ['autocrat'],
  theocracy: ['autocrat', 'social'],
  corporate: ['corporate'],
  communism: ['social'],
  confederacy: ['social'],
  cooperative: ['social'],
  democracy: ['social'],
}

/** The ethos a government can have: one, two for a Theocracy, none when unknown. */
export function ethosesOf(government: string | undefined): readonly Ethos[] {
  if (!government) return []
  return ETHOSES[government.toLowerCase().replace(/^\$government_|;$/g, '')] ?? []
}

export type LikelyConflict =
  { kind: 'war' | 'election'; reason: string } | { kind: 'either'; reason: string } | { kind: 'unknown' }

function names(ethoses: readonly Ethos[]): string {
  return ethoses.map((e) => ETHOS_LABEL[e]).join(' or ')
}

/** The kind of conflict two factions with these governments would fight. */
export function likelyConflict(government1: string | undefined, government2: string | undefined): LikelyConflict {
  const a = ethosesOf(government1)
  const b = ethosesOf(government2)
  if (a.length === 0 || b.length === 0) return { kind: 'unknown' }
  if (a.includes('criminal') || b.includes('criminal')) {
    return { kind: 'war', reason: 'Criminal factions always go to war' }
  }
  const shared = a.filter((e) => b.includes(e))
  if (shared.length === 0) {
    return { kind: 'war', reason: `${names(a)} against ${names(b)}` }
  }
  if (a.length === 1 && b.length === 1) {
    return { kind: 'election', reason: `both ${names(shared)}` }
  }
  // A Theocracy on one side or both: an election if its ethos matches, a war otherwise
  return { kind: 'either', reason: `a Theocracy can be Autocrat or Social (${names(a)} and ${names(b)})` }
}
