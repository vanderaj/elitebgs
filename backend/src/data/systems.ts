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

// System queries for the public API and the website.

import { sql, type Expression, type ExpressionBuilder, type SqlBool } from 'kysely'

import {
  isObjectId,
  normalizeId,
  toId,
  type Database,
  type FactionId,
  type SystemId,
  type SystemRow,
} from '@elitebgs/db'

import { db } from '../db.ts'
import { hasState, type NamedRecord } from './factions.ts'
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
  toNumber,
  validIds,
} from './pg.ts'

/** Lists match any of their values; names and symbols lowercase. Undefined means no filter. */
export interface SystemFilter {
  ids?: string[] | undefined
  names?: string[] | undefined
  nameBeginsWith?: string | undefined
  /** lower case; combines with the other name filters */
  nameContains?: string | undefined
  allegiances?: string[] | undefined
  governments?: string[] | undefined
  states?: string[] | undefined
  primaryEconomies?: string[] | undefined
  secondaryEconomies?: string[] | undefined
  securities?: string[] | undefined
  /** systems with any of these factions present */
  factionNames?: string[] | undefined
  /** the same by id (takes precedence over factionNames) */
  factionIds?: string[] | undefined
  /** and controlled by one of them */
  factionControl?: boolean
  /** systems near another */
  reference?: SystemReference | undefined
  /** systems where a present faction is in one of these states; likewise the next five, each on its own faction */
  activeStates?: string[] | undefined
  pendingStates?: string[] | undefined
  recoveringStates?: string[] | undefined
  /** one faction meets both bounds */
  influence?: { gt?: number; lt?: number } | undefined
  factionAllegiances?: string[] | undefined
  factionGovernments?: string[] | undefined
}

/** The reference system, by lowercase name or by id, and how far from it to look. */
export type SystemReference = ({ name: string } | { id: string }) & {
  /** in light years, on each axis (a cube) or as a sphere */
  distance: number
  /** the inner limit */
  distanceMin: number
  /** leave out the inner cube */
  excludeInner: boolean
  /** measure straight-line distance */
  sphere: boolean
}

export interface SystemPageOptions {
  history: HistoryWindow | null
  /** the present factions' history too */
  factionHistory: boolean
  /** each faction with its record */
  factionDetails: boolean
  /** without factions and conflicts */
  minimal: boolean
  page: number | string
  /** results per page (PAGE_SIZE when absent) */
  limit?: number
}

const POWERPLAY_COLUMNS = [
  'controlling_power',
  'powers',
  'powerplay_state',
  'powerplay_control_progress',
  'powerplay_reinforcement',
  'powerplay_undermining',
  'powerplay_conflict_progress',
  'powerplay_updated_at',
]

/**
 * A system's PowerPlay values as the API returns them, grouped in one object, or undefined
 * when no PowerPlay report has reached Elite BGS. Null values are left out.
 */
export function powerplayDoc(row: SystemRow): ApiDoc | undefined {
  if (row.powerplay_updated_at === null) return undefined
  const doc: ApiDoc = {
    powers: row.powers,
    conflict_progress: row.powerplay_conflict_progress,
    updated_at: row.powerplay_updated_at,
  }
  if (row.controlling_power !== null) doc.controlling_power = row.controlling_power
  if (row.powerplay_state !== null) doc.state = row.powerplay_state
  if (row.powerplay_control_progress !== null) doc.control_progress = row.powerplay_control_progress
  if (row.powerplay_reinforcement !== null) doc.reinforcement = row.powerplay_reinforcement
  if (row.powerplay_undermining !== null) doc.undermining = row.powerplay_undermining
  return doc
}

/** A system row as the API returns it. */
export function systemDoc(row: SystemRow): ApiDoc {
  const doc = toDoc(row, { omitNull: ['needs_permit', 'reserve_type'], drop: POWERPLAY_COLUMNS })
  doc.population = toNumber(row.population)
  const powerplay = powerplayDoc(row)
  if (powerplay) doc.powerplay = powerplay
  return doc
}

/** These systems as API documents, by id (missing ones are left out). */
export async function systemDocsById(ids: SystemId[]): Promise<Map<string, ApiDoc>> {
  if (ids.length === 0) return new Map()
  const rows = await db.selectFrom('systems').selectAll().where('_id', 'in', ids).execute()
  return new Map(rows.map((row) => [row._id, systemDoc(row)]))
}

/** The system's factions list names one of these (by name_lower or faction_id). */
function listsFaction(key: 'name_lower' | 'faction_id', values: string[]): Expression<SqlBool> {
  return sql<SqlBool>`exists (select 1 from jsonb_array_elements(s.factions) as f where f->>${key} = any(${values}::text[]))`
}

/**
 * One of the factions the system lists meets a condition. `fa` is the faction's record and
 * `p` its presence in this system (null when the faction's record doesn't list the system).
 *
 * Written as one set of matching systems rather than a check per system: a correlated
 * subquery expanded every system's factions list for each of the 160,000 systems (seconds),
 * where the set is built in one pass (a tenth of a second).
 */
function aPresentFaction(condition: Expression<SqlBool>): Expression<SqlBool> {
  return sql<SqlBool>`s._id in (
    select s2._id from systems as s2
      cross join lateral jsonb_array_elements(s2.factions) as f
      join factions as fa on fa._id = f->>'faction_id'
      left join faction_presence as p on p.faction_id = fa._id and p.system_id = s2._id
     where ${condition})`
}

function conditions(filter: SystemFilter) {
  return (eb: ExpressionBuilder<Database & { s: Database['systems'] }, 's'>) => {
    const and: Expression<SqlBool>[] = []
    if (filter.ids) {
      const ids = validIds<SystemId>(filter.ids)
      and.push(ids.length > 0 ? eb('s._id', 'in', ids) : matchNothing)
    }
    // A prefix replaces the exact names (as it always has)
    if (filter.nameBeginsWith !== undefined) and.push(eb('s.name_lower', 'like', startsWith(filter.nameBeginsWith)))
    else if (filter.names) and.push(eb('s.name_lower', 'in', filter.names))
    if (filter.nameContains !== undefined) and.push(eb('s.name_lower', 'like', containing(filter.nameContains)))
    if (filter.allegiances) and.push(eb('s.allegiance', 'in', filter.allegiances))
    if (filter.governments) and.push(eb('s.government', 'in', filter.governments))
    if (filter.states) and.push(eb('s.state', 'in', filter.states))
    if (filter.primaryEconomies) and.push(eb('s.primary_economy', 'in', filter.primaryEconomies))
    if (filter.secondaryEconomies) and.push(eb('s.secondary_economy', 'in', filter.secondaryEconomies))
    if (filter.securities) and.push(eb('s.security', 'in', filter.securities))
    // Factions by id take precedence over factions by name
    if (filter.factionIds) and.push(listsFaction('faction_id', validIds<FactionId>(filter.factionIds)))
    else if (filter.factionNames) and.push(listsFaction('name_lower', filter.factionNames))
    if (filter.factionControl) {
      if (filter.factionNames) and.push(eb('s.controlling_minor_faction', 'in', filter.factionNames))
      if (filter.factionIds) {
        const ids = validIds<FactionId>(filter.factionIds)
        and.push(ids.length > 0 ? eb('s.controlling_minor_faction_id', 'in', ids) : matchNothing)
      }
    }
    // Each of these may be met by a different faction
    if (filter.activeStates) and.push(aPresentFaction(hasState('p.active_states', filter.activeStates)))
    if (filter.pendingStates) and.push(aPresentFaction(hasState('p.pending_states', filter.pendingStates)))
    if (filter.recoveringStates) and.push(aPresentFaction(hasState('p.recovering_states', filter.recoveringStates)))
    if (filter.influence) {
      const { gt, lt } = filter.influence
      const range: Expression<SqlBool>[] = []
      if (gt !== undefined) range.push(sql<SqlBool>`p.influence > ${gt}`)
      if (lt !== undefined) range.push(sql<SqlBool>`p.influence < ${lt}`)
      if (range.length > 0) and.push(aPresentFaction(sql.join(range, sql` and `)))
    }
    if (filter.factionAllegiances) {
      and.push(aPresentFaction(sql<SqlBool>`fa.allegiance = any(${filter.factionAllegiances}::text[])`))
    }
    if (filter.factionGovernments) {
      and.push(aPresentFaction(sql<SqlBool>`fa.government = any(${filter.factionGovernments}::text[])`))
    }
    return eb.and(and)
  }
}

/** The systems query with the reference-system conditions, before paging. */
function systemsQuery(filter: SystemFilter) {
  const base = db.selectFrom('systems as s').where(conditions(filter))
  const reference = filter.reference
  if (!reference) return { query: base, distance: null }

  // The reference system (the first with that name); no reference system, no results
  const referenceSystem = db
    .selectFrom('systems')
    .select(['x', 'y', 'z'])
    .where(
      'name' in reference
        ? sql<SqlBool>`name_lower = ${reference.name}`
        : isObjectId(reference.id)
          ? sql<SqlBool>`_id = ${normalizeId(reference.id)}`
          : matchNothing,
    )
    .orderBy('_id')
    .limit(1)
  const cube = (half: number): Expression<SqlBool> =>
    sql<SqlBool>`(s.x > r.x - ${half} and s.x < r.x + ${half}
              and s.y > r.y - ${half} and s.y < r.y + ${half}
              and s.z > r.z - ${half} and s.z < r.z + ${half})`
  const distance = sql<number>`sqrt(power(s.x - r.x, 2) + power(s.y - r.y, 2) + power(s.z - r.z, 2))`
  let query = db
    .selectFrom('systems as s')
    .innerJoin(referenceSystem.as('r'), (join) => join.onTrue())
    .where(conditions(filter))
    .where(cube(reference.distance))
  if (reference.excludeInner) query = query.where(sql<SqlBool>`not ${cube(reference.distanceMin)}`)
  if (reference.sphere) {
    query = query.where(distance, '<=', reference.distance).where(distance, '>=', reference.distanceMin)
  }
  // The reference system's columns are only used in the SQL above: callers see the systems
  return { query: query as unknown as typeof base, distance }
}

/** System history for these systems, as the API returns it (without system_id), by system. */
async function systemHistory(systemIds: SystemId[], history: HistoryWindow): Promise<Map<string, ApiDoc[]>> {
  const numbered = db
    .selectFrom('system_history')
    .selectAll()
    .select(
      'count' in history
        ? // newest first, so count returns the latest entries
          sql<number>`row_number() over (partition by system_id order by updated_at desc, _id desc)`.as('n')
        : sql<number>`row_number() over (partition by system_id order by updated_at, _id)`.as('n'),
    )
    .where('system_id', 'in', systemIds)
  const windowed =
    'count' in history
      ? numbered
      : numbered.where('updated_at', '>=', history.from).where('updated_at', '<=', history.to)
  const windowRows = await db
    .selectFrom(windowed.as('h'))
    .selectAll()
    .where('h.n', '<=', 'count' in history ? history.count : HISTORY_CAP)
    .orderBy('h.system_id')
    .orderBy('h.n')
    .execute()
  // With carryForward, each system's last entry before the window comes first
  const carried =
    !('count' in history) && history.carryForward
      ? await db
          .selectFrom('systems as s')
          .innerJoinLateral(
            (eb) =>
              eb
                .selectFrom('system_history as sh')
                .selectAll('sh')
                .whereRef('sh.system_id', '=', 's._id')
                .where('sh.updated_at', '<', history.from)
                .orderBy('sh.updated_at', 'desc')
                .orderBy('sh._id', 'desc')
                .limit(1)
                .as('c'),
            (join) => join.onTrue(),
          )
          .selectAll('c')
          .where('s._id', 'in', systemIds)
          .execute()
      : []
  const rows = [...carried, ...windowRows]
  return new Map(
    [...groupBy(rows, (row) => row.system_id)].map(([id, list]) => [
      id,
      list.map((row) => {
        const doc = toDoc(row, { drop: ['system_id', 'n'] })
        doc.population = toNumber(row.population)
        return doc
      }),
    ]),
  )
}

/**
 * The last entry before `from` of each faction that was in these systems when the window started
 * (in them now, or with entries in the window), naming the faction. An entry saying it had left is
 * skipped. Oldest first, like the window.
 */
async function carriedFactionHistoryOf(
  systemIds: SystemId[],
  from: Date,
  to: Date,
): Promise<(Record<string, unknown> & { system_id: string })[]> {
  const keys = db
    .selectFrom('faction_presence as p')
    .select(['p.faction_id', 'p.system_id'])
    .where('p.system_id', 'in', systemIds)
    .union(
      db
        .selectFrom('faction_history as w')
        .select(['w.faction_id', 'w.system_id'])
        .where('w.system_id', 'in', systemIds)
        .where('w.updated_at', '>=', from)
        .where('w.updated_at', '<=', to),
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
    .innerJoin('factions as fa', 'fa._id', 'c.faction_id')
    .selectAll('c')
    .select(['fa.name as faction_name', 'fa.name_lower as faction_name_lower'])
    .where((eb) => eb.or([eb('c.left', 'is', null), eb('c.left', '=', false)]))
    .orderBy('c.system_id')
    .orderBy('c.updated_at')
    .orderBy('c._id')
    .execute()
}

/** The history of the factions in these systems, naming the faction, by system. */
async function factionHistoryOf(systemIds: SystemId[], history: HistoryWindow): Promise<Map<string, ApiDoc[]>> {
  const base = db
    .selectFrom('faction_history as h')
    .innerJoin('factions as fa', 'fa._id', 'h.faction_id')
    .selectAll('h')
    .select(['fa.name as faction_name', 'fa.name_lower as faction_name_lower'])
    .where('h.system_id', 'in', systemIds)
  let rows: (Record<string, unknown> & { system_id: string })[]
  if ('count' in history) {
    // The latest `count` entries of each faction; factions in id order, newest first
    const latest = base.select(
      sql<number>`row_number() over (partition by h.system_id, h.faction_id order by h.updated_at desc, h._id desc)`.as(
        'n',
      ),
    )
    const capped = db
      .selectFrom(latest.as('l'))
      .selectAll('l')
      .select(
        sql<number>`row_number() over (partition by l.system_id order by l.faction_id, l.updated_at desc, l._id desc)`.as(
          'm',
        ),
      )
      .where('l.n', '<=', history.count)
    rows = await db
      .selectFrom(capped.as('c'))
      .selectAll()
      .where('c.m', '<=', HISTORY_CAP)
      .orderBy('c.system_id')
      .orderBy('c.m')
      .execute()
  } else {
    // Oldest first, _id breaking ties
    const inWindow = base
      .select(sql<number>`row_number() over (partition by h.system_id order by h.updated_at, h._id)`.as('n'))
      .where('h.updated_at', '>=', history.from)
      .where('h.updated_at', '<=', history.to)
    const windowRows = await db
      .selectFrom(inWindow.as('w'))
      .selectAll()
      .where('w.n', '<=', HISTORY_CAP)
      .orderBy('w.system_id')
      .orderBy('w.n')
      .execute()
    rows = history.carryForward
      ? [...(await carriedFactionHistoryOf(systemIds, history.from, history.to)), ...windowRows]
      : windowRows
  }
  return new Map(
    [...groupBy(rows, (row) => row.system_id)].map(([id, list]) => [
      id,
      list.map((row) => toDoc(row, { drop: ['system_id', 'system', 'system_lower', 'n', 'm'], omitNull: ['left'] })),
    ]),
  )
}

/** The faction records of these systems' factions, each with its presence in that system. */
async function factionDetailsOf(systems: SystemRow[]): Promise<Map<string, Map<string, ApiDoc>>> {
  const factionIds = [
    ...new Set(systems.flatMap((system) => system.factions.flatMap((f) => (f.faction_id ? [f.faction_id] : [])))),
  ].filter(isObjectId)
  if (factionIds.length === 0) return new Map()
  const [factions, presences] = await Promise.all([
    db.selectFrom('factions').selectAll().where('_id', 'in', factionIds).execute(),
    db
      .selectFrom('faction_presence')
      .selectAll()
      .where('faction_id', 'in', factionIds)
      .where(
        'system_id',
        'in',
        systems.map((system) => system._id),
      )
      .execute(),
  ])
  const presenceOf = new Map(presences.map((p) => [`${p.faction_id}|${p.system_id}`, p]))
  const details = new Map<string, Map<string, ApiDoc>>()
  for (const system of systems) {
    const bySystem = new Map<string, ApiDoc>()
    for (const faction of factions) {
      const presence = presenceOf.get(`${faction._id}|${system._id}`)
      bySystem.set(faction._id, {
        ...toDoc(faction, { omitNull: ['home_system_name', 'is_player_faction'] }),
        // null when the faction's record doesn't list this system (the two records disagree)
        faction_presence: presence ? toDoc(presence, { drop: ['faction_id', 'position'] }) : null,
      })
    }
    details.set(system._id, bySystem)
  }
  return details
}

/**
 * How many stations and installations each faction owns in each of these systems, keyed
 * `system|faction`. An installation named like a station of its system is the station (as the
 * installations list has it), so it isn't counted twice.
 */
async function assetCounts(systemIds: SystemRow['_id'][]): Promise<Map<string, number>> {
  if (systemIds.length === 0) return new Map()
  const [stations, installations] = await Promise.all([
    db
      .selectFrom('stations')
      .select(['system_id', 'controlling_minor_faction_id', (eb) => eb.fn.countAll<string>().as('n')])
      .where('system_id', 'in', systemIds)
      .where('controlling_minor_faction_id', 'is not', null)
      .groupBy(['system_id', 'controlling_minor_faction_id'])
      .execute(),
    db
      .selectFrom('installations as i')
      .select(['i.system_id', 'i.controlling_minor_faction_id', (eb) => eb.fn.countAll<string>().as('n')])
      .where('i.system_id', 'in', systemIds)
      .where('i.controlling_minor_faction_id', 'is not', null)
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom('stations as st')
              .select('st._id')
              .whereRef('st.system_id', '=', 'i.system_id')
              .whereRef('st.name_lower', '=', 'i.name_lower'),
          ),
        ),
      )
      .groupBy(['i.system_id', 'i.controlling_minor_faction_id'])
      .execute(),
  ])
  const counts = new Map<string, number>()
  // Both are set: the queries matched on the system and left out assets with no owner
  for (const row of [...stations, ...installations]) {
    const key = `${String(row.system_id)}|${String(row.controlling_minor_faction_id)}`
    counts.set(key, (counts.get(key) ?? 0) + Number(row.n))
  }
  return counts
}

/** One page of systems, with their history and faction details when asked for. */
export async function findSystemsPage(
  filter: SystemFilter,
  { history, factionHistory, factionDetails, minimal, page: requestedPage, limit = PAGE_SIZE }: SystemPageOptions,
): Promise<ApiPage> {
  const page = pageNumber(requestedPage)
  const { query, distance } = systemsQuery(filter)
  const counted = await query.select((eb) => eb.fn.countAll<string>().as('total')).executeTakeFirst()
  const total = Number(counted?.total ?? 0)
  let pageQuery = query.selectAll('s')
  // Nearest first from a reference system
  pageQuery = distance
    ? pageQuery.select(distance.as('distanceFromReferenceSystem')).orderBy(distance).orderBy('s._id')
    : pageQuery.orderBy('s._id')
  const systems = (await pageQuery
    .limit(limit)
    .offset((page - 1) * limit)
    .execute()) as (SystemRow & { distanceFromReferenceSystem?: number })[]
  const ids = systems.map((system) => system._id)

  const [histories, factionHistories, details, assets] = await Promise.all([
    history && ids.length > 0 ? systemHistory(ids, history) : null,
    history && factionHistory && ids.length > 0 ? factionHistoryOf(ids, history) : null,
    factionDetails && !minimal ? factionDetailsOf(systems) : null,
    factionDetails && !minimal ? assetCounts(ids) : null,
  ])

  const docs = systems.map((system) => {
    const doc = systemDoc(system)
    if (minimal) {
      delete doc.factions
      delete doc.conflicts
    } else if (details) {
      const bySystem = details.get(system._id)
      doc.factions = system.factions.map((faction) => {
        const record = faction.faction_id ? bySystem?.get(faction.faction_id) : undefined
        const owned = faction.faction_id ? { assets: assets?.get(`${system._id}|${faction.faction_id}`) ?? 0 } : {}
        return record ? { ...faction, ...owned, faction_details: record } : { ...faction, ...owned }
      })
    }
    if (histories) doc.history = histories.get(system._id) ?? []
    if (factionHistories) doc.faction_history = factionHistories.get(system._id) ?? []
    return doc
  })
  return pageOf(docs, total, page, limit)
}

/** A system's id and name, or null when there is none with that id. */
export async function findSystemName(id: string): Promise<NamedRecord<SystemId> | null> {
  const systemId = toId<SystemId>(id)
  if (systemId === null) return null
  const system = await db
    .selectFrom('systems')
    .select(['_id', 'name', 'name_lower'])
    .where('_id', '=', systemId)
    .executeTakeFirst()
  return system ?? null
}
