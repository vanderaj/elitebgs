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

// Where a faction in Expansion is likely to go. Expansion looks for a target in a cube of 20 ly
// on each side of the source system (per axis, not a sphere); when it finds none (a misfire), it
// looks again out to 30 ly. Pure functions, so tests need no database.

import type { FactionId, SystemId } from '@elitebgs/db'

/** Half the side of the cube searched first, in light years */
export const EXPANSION_RANGE = 20
/** Half the side of the cube searched after a misfire */
export const EXTENDED_RANGE = 30
/** A system with this many factions is full: expanding there is an invasion */
export const FULL_SYSTEM = 7

/** A populated system the faction is not in, within EXTENDED_RANGE of the source. */
export interface ExpansionTarget {
  _id: SystemId
  name: string
  /** straight-line distance from the source system, in light years */
  distance: number
  /** how many factions are in the system now */
  factions: number
  population?: number
  controlling_minor_faction?: string
  controlling_minor_faction_id?: FactionId
  /** FULL_SYSTEM factions or more: the faction would have to fight its way in */
  invasion: boolean
  /** the faction was in this system before and retreated from it */
  retreated: boolean
  /** outside the first cube: only a target after a misfire */
  extended: boolean
}

/**
 * Lower is likelier: a system with room the faction never retreated from, then a full system
 * (an invasion), then a system with room it retreated from, then a full one it retreated from.
 */
function preference(target: ExpansionTarget): number {
  return (target.retreated ? 2 : 0) + (target.invasion ? 1 : 0)
}

/** The most likely target: the first cube's best, else the extended cube's, else none. */
export function likelyTarget(targets: readonly ExpansionTarget[]): ExpansionTarget | null {
  for (const extended of [false, true]) {
    let best: ExpansionTarget | null = null
    for (const target of targets) {
      if (target.extended !== extended) continue
      if (
        !best ||
        preference(target) < preference(best) ||
        (preference(target) === preference(best) && target.distance < best.distance)
      ) {
        best = target
      }
    }
    if (best) return best
  }
  return null
}
