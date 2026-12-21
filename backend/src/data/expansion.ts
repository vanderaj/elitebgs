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

// Queries for expansion targets (upstream issue #109): the source system, the expanding faction
// and the systems around the source it could expand to.

import { sql, type SqlBool } from 'kysely'

import { toId, type FactionId, type SystemId } from '@elitebgs/db'

import { db } from '../db.ts'
import { EXPANSION_RANGE, EXTENDED_RANGE, FULL_SYSTEM, type ExpansionTarget } from '../modules/bgs/expansion.ts'
import type { NamedRecord } from './factions.ts'
import { toNumber } from './pg.ts'

/** The system a faction expands from: where it is and who controls it. */
export interface SourceSystem {
  _id: SystemId
  name: string
  x: number
  y: number
  z: number
  controlling_minor_faction_id: FactionId | null
}

/** The system with this id, or the first with this lowercase name; null without coordinates. */
export async function findSourceSystem(by: { id: string } | { name: string }): Promise<SourceSystem | null> {
  let query = db
    .selectFrom('systems')
    .select(['_id', 'name', 'x', 'y', 'z', 'controlling_minor_faction_id'])
    .orderBy('_id')
    .limit(1)
  if ('id' in by) {
    const id = toId<SystemId>(by.id)
    if (id === null) return null
    query = query.where('_id', '=', id)
  } else {
    query = query.where('name_lower', '=', by.name)
  }
  const row = await query.executeTakeFirst()
  if (!row || row.x === null || row.y === null || row.z === null) return null
  return { ...row, x: row.x, y: row.y, z: row.z }
}

/** The faction with this lowercase name, or null. */
export async function findFactionByName(name: string): Promise<NamedRecord<FactionId> | null> {
  const faction = await db
    .selectFrom('factions')
    .select(['_id', 'name', 'name_lower'])
    .where('name_lower', '=', name)
    .executeTakeFirst()
  return faction ?? null
}

/** Every populated system within EXTENDED_RANGE (per axis) of `source` that `factionId` is not in, nearest first. */
export async function findExpansionTargets(source: SourceSystem, factionId: FactionId): Promise<ExpansionTarget[]> {
  const { x, y, z } = source
  const cube = (half: number) =>
    sql<SqlBool>`(abs(s.x - ${x}) <= ${half} and abs(s.y - ${y}) <= ${half} and abs(s.z - ${z}) <= ${half})`
  const rows = await db
    .selectFrom('systems as s')
    .select([
      's._id',
      's.name',
      's.population',
      's.controlling_minor_faction_cased',
      's.controlling_minor_faction_id',
      sql<number>`sqrt(power(s.x - ${x}, 2) + power(s.y - ${y}, 2) + power(s.z - ${z}, 2))`.as('distance'),
      sql<number>`jsonb_array_length(s.factions)`.as('factions'),
      sql<boolean>`not ${cube(EXPANSION_RANGE)}`.as('extended'),
      sql<boolean>`exists (
        select 1 from faction_history h
        where h.faction_id = ${factionId} and h.system_id = s._id and h."left"
      )`.as('retreated'),
    ])
    // The bounds first, so the coordinates index narrows the search
    .where('s.x', '>=', x - EXTENDED_RANGE)
    .where('s.x', '<=', x + EXTENDED_RANGE)
    .where(cube(EXTENDED_RANGE))
    .where('s._id', '!=', source._id)
    .where('s.population', '>', '0')
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('faction_presence as p')
            .select('p.system_id')
            .whereRef('p.system_id', '=', 's._id')
            .where('p.faction_id', '=', factionId),
        ),
      ),
    )
    .orderBy('distance')
    .orderBy('s._id')
    .execute()
  return rows.map((row) => {
    const target: ExpansionTarget = {
      _id: row._id,
      name: row.name,
      distance: Math.round(row.distance * 100) / 100,
      factions: row.factions,
      invasion: row.factions >= FULL_SYSTEM,
      retreated: row.retreated,
      extended: row.extended,
    }
    const population = toNumber(row.population)
    if (population !== null) target.population = population
    if (row.controlling_minor_faction_cased !== null) {
      target.controlling_minor_faction = row.controlling_minor_faction_cased
    }
    if (row.controlling_minor_faction_id !== null) {
      target.controlling_minor_faction_id = row.controlling_minor_faction_id
    }
    return target
  })
}
