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

// Installation queries for the public API. An installation with the name of a station in its
// system is left out: the listener records conflict stakes it doesn't know as installations,
// and some turn out to be stations or settlements nobody had visited yet.

import type { Expression, SqlBool } from 'kysely'

import type { FactionId, InstallationId, SystemId } from '@elitebgs/db'

import { db } from '../db.ts'
import { type ApiPage, matchNothing, PAGE_SIZE, pageNumber, pageOf, toDoc, validIds } from './pg.ts'

/** Lists match any of their values; names lower case. Undefined means no filter. */
export interface InstallationFilter {
  ids?: string[] | undefined
  names?: string[] | undefined
  /** system names */
  systems?: string[] | undefined
  systemIds?: string[] | undefined
  /** owner faction names */
  factionNames?: string[] | undefined
  factionIds?: string[] | undefined
}

/** The installations matching the filter, with their system and owner joined. */
function filtered(filter: InstallationFilter) {
  return db
    .selectFrom('installations as i')
    .innerJoin('systems as s', 's._id', 'i.system_id')
    .leftJoin('factions as f', 'f._id', 'i.controlling_minor_faction_id')
    .where((eb) => {
      const and: Expression<SqlBool>[] = [
        eb.not(
          eb.exists(
            eb
              .selectFrom('stations as st')
              .select('st._id')
              .whereRef('st.system_id', '=', 'i.system_id')
              .whereRef('st.name_lower', '=', 'i.name_lower'),
          ),
        ),
      ]
      if (filter.ids) {
        const ids = validIds<InstallationId>(filter.ids)
        and.push(ids.length > 0 ? eb('i._id', 'in', ids) : matchNothing)
      }
      if (filter.names) and.push(eb('i.name_lower', 'in', filter.names))
      if (filter.systems) and.push(eb('s.name_lower', 'in', filter.systems))
      if (filter.systemIds) {
        const ids = validIds<SystemId>(filter.systemIds)
        and.push(ids.length > 0 ? eb('i.system_id', 'in', ids) : matchNothing)
      }
      // The owner: by id, which takes the place of names when both are given
      if (filter.factionIds) {
        const ids = validIds<FactionId>(filter.factionIds)
        and.push(ids.length > 0 ? eb('i.controlling_minor_faction_id', 'in', ids) : matchNothing)
      } else if (filter.factionNames) and.push(eb('f.name_lower', 'in', filter.factionNames))
      return eb.and(and)
    })
}

/** One page of installations, by system and name. */
export async function findInstallationsPage(
  filter: InstallationFilter,
  { page: requestedPage, limit = PAGE_SIZE }: { page: number | string; limit?: number },
): Promise<ApiPage> {
  const page = pageNumber(requestedPage)
  const counted = await filtered(filter)
    .select((eb) => eb.fn.countAll<string>().as('total'))
    .executeTakeFirst()
  const rows = await filtered(filter)
    .select([
      'i._id',
      'i.name',
      'i.name_lower',
      's.name as system',
      's.name_lower as system_lower',
      'i.system_id',
      'i.seen_in',
      'f.name_lower as controlling_minor_faction',
      'f.name as controlling_minor_faction_cased',
      'i.controlling_minor_faction_id',
      'i.controlling_minor_faction_updated_at',
      'i.controlling_minor_faction_source',
      'i.first_seen',
      'i.last_seen',
    ])
    .orderBy('s.name_lower')
    .orderBy('i.name_lower')
    .orderBy('i._id')
    .limit(limit)
    .offset((page - 1) * limit)
    .execute()
  const docs = rows.map((row) => ({
    ...toDoc(row, {
      omitNull: [
        'controlling_minor_faction',
        'controlling_minor_faction_cased',
        'controlling_minor_faction_id',
        'controlling_minor_faction_updated_at',
        'controlling_minor_faction_source',
      ],
    }),
    identified: row.seen_in.includes('signal'),
  }))
  return pageOf(docs, Number(counted?.total ?? 0), page, limit)
}
