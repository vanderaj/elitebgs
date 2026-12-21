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

// GET /expansion-targets: where a faction in Expansion from a system could go, and the most
// likely target (upstream issue #109).

import { BadRequestError, NotFoundError } from '@elitebgs/service'

import { findExpansionTargets, findFactionByName, findSourceSystem } from '../data/expansion.ts'
import { findFactionName } from '../data/factions.ts'
import { EXPANSION_RANGE, EXTENDED_RANGE, likelyTarget, type ExpansionTarget } from '../modules/bgs/expansion.ts'

import type { ApiQuery } from './query.ts'

export interface ExpansionTargets {
  system: { _id: string; name: string }
  faction: { _id: string; name: string }
  range: number
  extendedRange: number
  /** the most likely target, or null when there is none (the expansion fails) */
  likely: ExpansionTarget | null
  targets: ExpansionTarget[]
}

/** The targets for `system`/`systemId` and `faction`/`factionId` (the controller by default). */
export async function listExpansionTargets(q: ApiQuery): Promise<ExpansionTargets> {
  if (q.systemId === undefined && q.system === undefined) throw new BadRequestError('Add system or systemId')
  const source = await findSourceSystem(
    q.systemId !== undefined ? { id: q.systemId } : { name: (q.system ?? '').toLowerCase() },
  )
  if (!source) throw new NotFoundError('No system with that name or id and known coordinates')

  const faction =
    q.factionId !== undefined
      ? await findFactionName(q.factionId)
      : q.faction !== undefined
        ? await findFactionByName(q.faction.toLowerCase())
        : source.controlling_minor_faction_id !== null
          ? await findFactionName(source.controlling_minor_faction_id)
          : null
  if (!faction) {
    throw new NotFoundError(
      q.factionId !== undefined || q.faction !== undefined
        ? 'No faction with that name or id'
        : 'The system has no controlling faction: add faction or factionId',
    )
  }

  const targets = await findExpansionTargets(source, faction._id)
  return {
    system: { _id: source._id, name: source.name },
    faction: { _id: faction._id, name: faction.name },
    range: EXPANSION_RANGE,
    extendedRange: EXTENDED_RANGE,
    likely: likelyTarget(targets),
    targets,
  }
}
