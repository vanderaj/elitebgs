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

// Faction queries for the public API and the website.

import { sql, type ExpressionBuilder, type Expression, type SqlBool } from 'kysely'

import { toId, type Database, type FactionId, type SystemId } from '@elitebgs/db'

import { db } from '../db.ts'
import {
  type ApiDoc,
  type ApiPage,
  type HistoryWindow,
  groupBy,
  HISTORY_CAP,
  matchNothing,
  PAGE_SIZE,
  pageNumber,
  pageOf,
  containing,
  startsWith,
  toDoc,
  validIds,
} from './pg.ts'
import { systemDocsById } from './systems.ts'

/** Lists match any of their values; names and symbols lowercase. Undefined means no filter. */
export interface FactionFilter {
  ids?: string[] | undefined
  names?: string[] | undefined
  nameBeginsWith?: string | undefined
  /** lower case; combines with the other name filters */
  nameContains?: string | undefined
  allegiances?: string[] | undefined
  governments?: string[] | undefined
  /** names of systems the faction is present in */
  systems?: string[] | undefined
  systemIds?: string[] | undefined
  /** these, and the pending, recovering and influence filters, must all hold in the same system */
  activeStates?: string[] | undefined
  pendingStates?: string[] | undefined
  recoveringStates?: string[] | undefined
  influenceGT?: number | undefined
  influenceLT?: number | undefined
}

export interface FactionPageOptions {
  history: HistoryWindow | null
  /** only these systems' history (filterSystemInHistory) */
  historySystems: { names: string[] } | { ids: string[] } | null
  /** each presence with its system's record */
  systemDetails: boolean
  /** without the presences */
  minimal: boolean
  page: number | string
  /** results per page (PAGE_SIZE when absent) */
  limit?: number
}

/** A jsonb list of { state } objects has an entry with one of these states. */
export function hasState(column: string, states: string[]): Expression<SqlBool> {
  // Containment (@>) rather than expanding the list: an entry with that state, whatever else
  // it holds (a trend), and far cheaper over hundreds of thousands of presences
  const wanted = states.map((state) => JSON.stringify([{ state }]))
  return sql<SqlBool>`${sql.ref(column)} @> any(${wanted}::jsonb[])`
}

function factionConditions(filter: FactionFilter) {
  return (eb: ExpressionBuilder<Database, 'factions'>) => {
    const and: Expression<SqlBool>[] = []
    if (filter.ids) {
      const ids = validIds<FactionId>(filter.ids)
      and.push(ids.length > 0 ? eb('factions._id', 'in', ids) : matchNothing)
    }
    // A prefix replaces the exact names (as it always has)
    if (filter.nameBeginsWith !== undefined) and.push(eb('name_lower', 'like', startsWith(filter.nameBeginsWith)))
    else if (filter.names) and.push(eb('name_lower', 'in', filter.names))
    if (filter.nameContains !== undefined) and.push(eb('name_lower', 'like', containing(filter.nameContains)))
    if (filter.allegiances) and.push(eb('allegiance', 'in', filter.allegiances))
    if (filter.governments) and.push(eb('government', 'in', filter.governments))
    const presence = eb
      .selectFrom('faction_presence as p')
      .select(sql`1`.as('one'))
      .whereRef('p.faction_id', '=', 'factions._id')
    if (filter.systems) {
      const systems = filter.systems
      and.push(eb.exists(presence.where('p.system_name_lower', 'in', systems)))
    }
    if (filter.systemIds) {
      const systemIds = validIds<SystemId>(filter.systemIds)
      and.push(systemIds.length > 0 ? eb.exists(presence.where('p.system_id', 'in', systemIds)) : matchNothing)
    }
    // The state and influence filters must all hold in one system
    const inOneSystem: Expression<SqlBool>[] = []
    if (filter.activeStates) inOneSystem.push(hasState('p.active_states', filter.activeStates))
    if (filter.pendingStates) inOneSystem.push(hasState('p.pending_states', filter.pendingStates))
    if (filter.recoveringStates) inOneSystem.push(hasState('p.recovering_states', filter.recoveringStates))
    if (filter.influenceGT !== undefined) inOneSystem.push(sql<SqlBool>`p.influence > ${filter.influenceGT}`)
    if (filter.influenceLT !== undefined) inOneSystem.push(sql<SqlBool>`p.influence < ${filter.influenceLT}`)
    if (inOneSystem.length > 0) and.push(eb.exists(presence.where((p) => p.and(inOneSystem))))
    return eb.and(and)
  }
}

/**
 * The last entry before `from` of each faction in each system it was in when the window started:
 * the systems it is in now or has entries in the window, for the systems asked for. An entry
 * saying it had left is skipped. Oldest first, like the window.
 */
async function carriedFactionHistory(
  factionIds: FactionId[],
  from: Date,
  to: Date,
  historySystems: FactionPageOptions['historySystems'],
): Promise<(Record<string, unknown> & { faction_id: string })[]> {
  const names = historySystems && 'names' in historySystems ? historySystems.names : null
  const systemIds = historySystems && 'ids' in historySystems ? validIds<SystemId>(historySystems.ids) : null
  if (systemIds?.length === 0) return []
  const keys = db
    .selectFrom('faction_presence as p')
    .select(['p.faction_id', 'p.system_id'])
    .where('p.faction_id', 'in', factionIds)
    .$if(names !== null, (q) => q.where('p.system_name_lower', 'in', names ?? []))
    .$if(systemIds !== null, (q) => q.where('p.system_id', 'in', systemIds ?? []))
    .union(
      db
        .selectFrom('faction_history as w')
        .select(['w.faction_id', 'w.system_id'])
        .where('w.faction_id', 'in', factionIds)
        .where('w.updated_at', '>=', from)
        .where('w.updated_at', '<=', to)
        .$if(names !== null, (q) => q.where('w.system_lower', 'in', names ?? []))
        .$if(systemIds !== null, (q) => q.where('w.system_id', 'in', systemIds ?? [])),
    )
  return db
    .selectFrom(keys.as('k'))
    .innerJoinLateral(
      (eb) =>
        eb
          .selectFrom('faction_history as fh')
          .selectAll('fh')
          .whereRef('fh.faction_id', '=', 'k.faction_id')
          .whereRef('fh.system_id', '=', 'k.system_id')
          .where('fh.updated_at', '<', from)
          .orderBy('fh.updated_at', 'desc')
          .orderBy('fh._id', 'desc')
          .limit(1)
          .as('c'),
      (join) => join.onTrue(),
    )
    .selectAll('c')
    .where((eb) => eb.or([eb('c.left', 'is', null), eb('c.left', '=', false)]))
    .orderBy('c.faction_id')
    .orderBy('c.updated_at')
    .orderBy('c._id')
    .execute()
}

/** History rows for these factions, as the API returns them (without faction_id), by faction. */
async function factionHistory(
  factionIds: FactionId[],
  history: HistoryWindow,
  historySystems: FactionPageOptions['historySystems'],
): Promise<Map<string, ApiDoc[]>> {
  const systemCondition = (eb: ExpressionBuilder<Database, 'faction_history'>) => {
    if (!historySystems) return eb.lit(true)
    if ('names' in historySystems) return eb('system_lower', 'in', historySystems.names)
    const ids = validIds<SystemId>(historySystems.ids)
    return ids.length > 0 ? eb('faction_history.system_id', 'in', ids) : matchNothing
  }
  let rows: (Record<string, unknown> & { faction_id: string })[]
  if ('count' in history) {
    // The latest `count` entries in each system: the faction's current systems, or the
    // systems asked for. Newest first within each system, systems in id order.
    const latest = db
      .selectFrom('faction_history')
      .selectAll('faction_history')
      .select(
        sql<number>`row_number() over (partition by faction_history.faction_id, faction_history.system_id
                                       order by faction_history.updated_at desc, faction_history._id desc)`.as('n'),
      )
      .where('faction_history.faction_id', 'in', factionIds)
      .where((eb) =>
        historySystems
          ? systemCondition(eb)
          : eb.exists(
              eb
                .selectFrom('faction_presence as p')
                .select(sql`1`.as('one'))
                .whereRef('p.faction_id', '=', 'faction_history.faction_id')
                .whereRef('p.system_id', '=', 'faction_history.system_id'),
            ),
      )
    const capped = db
      .selectFrom(latest.as('h'))
      .selectAll('h')
      .select(
        sql<number>`row_number() over (partition by h.faction_id order by h.system_id, h.updated_at desc, h._id desc)`.as(
          'm',
        ),
      )
      .where('h.n', '<=', history.count)
    rows = await db
      .selectFrom(capped.as('c'))
      .selectAll('c')
      .where('c.m', '<=', HISTORY_CAP)
      .orderBy('c.faction_id')
      .orderBy('c.system_id')
      .orderBy('c.updated_at', 'desc')
      .orderBy('c._id', 'desc')
      .execute()
  } else {
    // Oldest first, _id breaking ties
    const inWindow = db
      .selectFrom('faction_history')
      .selectAll('faction_history')
      .select(
        sql<number>`row_number() over (partition by faction_history.faction_id order by faction_history.updated_at, faction_history._id)`.as(
          'n',
        ),
      )
      .where('faction_history.faction_id', 'in', factionIds)
      .where('faction_history.updated_at', '>=', history.from)
      .where('faction_history.updated_at', '<=', history.to)
      .where(systemCondition)
    const windowRows = await db
      .selectFrom(inWindow.as('h'))
      .selectAll('h')
      .where('h.n', '<=', HISTORY_CAP)
      .orderBy('h.faction_id')
      .orderBy('h.updated_at')
      .orderBy('h._id')
      .execute()
    // The carried entries are older than the window, so they come first
    rows = history.carryForward
      ? [...(await carriedFactionHistory(factionIds, history.from, history.to, historySystems)), ...windowRows]
      : windowRows
  }
  const docs = rows.map((row) => ({
    factionId: row.faction_id,
    doc: toDoc(row, { drop: ['faction_id', 'n', 'm'], omitNull: ['left'] }),
  }))
  return new Map([...groupBy(docs, (d) => d.factionId)].map(([id, list]) => [id, list.map((d) => d.doc)]))
}

/** One page of factions, with their history and system details when asked for. */
export async function findFactionsPage(
  filter: FactionFilter,
  { history, historySystems, systemDetails, minimal, page: requestedPage, limit = PAGE_SIZE }: FactionPageOptions,
): Promise<ApiPage> {
  const page = pageNumber(requestedPage)
  const where = factionConditions(filter)
  const [{ total } = { total: 0 }] = await db
    .selectFrom('factions')
    .select((eb) => eb.fn.countAll<string>().as('total'))
    .where(where)
    .execute()
    .then((rows) => rows.map((row) => ({ total: Number(row.total) })))
  const factions = await db
    .selectFrom('factions')
    .selectAll()
    .where(where)
    .orderBy('_id')
    .limit(limit)
    .offset((page - 1) * limit)
    .execute()
  const ids = factions.map((faction) => faction._id)

  let presences = new Map<string, ApiDoc[]>()
  if (!minimal && ids.length > 0) {
    const rows = await db
      .selectFrom('faction_presence')
      .selectAll()
      .where('faction_id', 'in', ids)
      .orderBy('faction_id')
      .orderBy('position')
      .execute()
    const details = systemDetails ? await systemDocsById([...new Set(rows.map((row) => row.system_id))]) : null
    presences = new Map(
      [...groupBy(rows, (row) => row.faction_id)].map(([id, list]) => [
        id,
        list.map((row) => {
          const doc = toDoc(row, { drop: ['faction_id', 'position'] })
          // Left out when the system has no record (the two records disagree)
          const system = details?.get(row.system_id)
          if (system) doc.system_details = system
          return doc
        }),
      ]),
    )
  }
  const histories = history && ids.length > 0 ? await factionHistory(ids, history, historySystems) : null

  const docs = factions.map((faction) => {
    const doc = toDoc(faction, { omitNull: ['home_system_name', 'is_player_faction'] })
    if (!minimal) doc.faction_presence = presences.get(faction._id) ?? []
    if (histories) doc.history = histories.get(faction._id) ?? []
    return doc
  })
  return pageOf(docs, total, page, limit)
}

/** A faction's or system's id and name. */
export interface NamedRecord<TId extends FactionId | SystemId = FactionId | SystemId> {
  _id: TId
  name: string
  name_lower: string
}

/** A faction's id and name, or null when there is none with that id. */
export async function findFactionName(id: string): Promise<NamedRecord<FactionId> | null> {
  const factionId = toId<FactionId>(id)
  if (factionId === null) return null
  const faction = await db
    .selectFrom('factions')
    .select(['_id', 'name', 'name_lower'])
    .where('_id', '=', factionId)
    .executeTakeFirst()
  return faction ?? null
}

/** The names of the factions with these ids, in no particular order; unknown ids are left out. */
export async function findFactionNames(ids: FactionId[]): Promise<NamedRecord<FactionId>[]> {
  if (ids.length === 0) return []
  return db.selectFrom('factions').select(['_id', 'name', 'name_lower']).where('_id', 'in', ids).execute()
}
