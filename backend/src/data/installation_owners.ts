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

// Installation owners reported by logged-in commanders, and the record of each change that lets
// an administrator revert it. EDDN names an owner only when a conflict stakes the installation.
// The newest report wins: a change counts as reported when it was made, and the listener
// replaces it with a conflict message newer than that (never an older one).

import { sql } from 'kysely'

import type { FactionId, InstallationId, OwnerChangeId, OwnerSource, UserId } from '@elitebgs/db'

import { db } from '../db.ts'
import { PAGE_SIZE } from './pg.ts'

export type SetOwnerResult =
  | { result: 'changed' | 'unchanged' }
  /** no such installation */
  | { result: 'not-found' }
  /** the faction isn't one of those in the installation's system now */
  | { result: 'not-present' }

/**
 * Set an installation's owner to a faction now present in its system, as `userId` reports it,
 * and record the change with what it replaced. Choosing the current owner records nothing.
 */
export async function setInstallationOwner({
  installationId,
  factionId,
  userId,
}: {
  installationId: InstallationId
  factionId: FactionId
  userId: UserId
}): Promise<SetOwnerResult> {
  return db.transaction().execute(async (trx) => {
    // Locked, so two reports at once are recorded one after the other with the right "previous"
    const installation = await trx
      .selectFrom('installations')
      .select([
        'system_id',
        'controlling_minor_faction_id',
        'controlling_minor_faction_updated_at',
        'controlling_minor_faction_source',
      ])
      .where('_id', '=', installationId)
      .forUpdate()
      .executeTakeFirst()
    if (!installation) return { result: 'not-found' }
    const present = await trx
      .selectFrom('faction_presence')
      .select('faction_id')
      .where('system_id', '=', installation.system_id)
      .where('faction_id', '=', factionId)
      .executeTakeFirst()
    if (!present) return { result: 'not-present' }
    if (installation.controlling_minor_faction_id === factionId) return { result: 'unchanged' }
    // One time for both rows, at the millisecond precision JavaScript reads back, so the change
    // and the installation's report time compare equal
    const now = new Date()
    await trx
      .insertInto('installation_owner_changes')
      .values({
        changed_at: now,
        installation_id: installationId,
        user_id: userId,
        faction_id: factionId,
        previous_faction_id: installation.controlling_minor_faction_id,
        previous_updated_at: installation.controlling_minor_faction_updated_at,
        previous_source: installation.controlling_minor_faction_source,
      })
      .execute()
    await trx
      .updateTable('installations')
      .set({
        controlling_minor_faction_id: factionId,
        controlling_minor_faction_updated_at: now,
        controlling_minor_faction_source: 'commander',
      })
      .where('_id', '=', installationId)
      .execute()
    return { result: 'changed' }
  })
}

/** One change as the admin page lists it: names joined in, users by name. */
export interface OwnerChange {
  _id: OwnerChangeId
  installation_id: InstallationId
  installation: string
  system_id: string
  system: string
  faction_id: FactionId
  faction: string
  previous_faction_id: FactionId | null
  previous_faction: string | null
  previous_source: OwnerSource | null
  /** null once the account is deleted */
  user_id: UserId | null
  username: string | null
  changed_at: Date
  reverted_at: Date | null
  reverted_by_username: string | null
  /** whether the installation still has this change's owner, so reverting it is possible */
  current: boolean
}

export interface OwnerChangePage {
  docs: OwnerChange[]
  total: number
  limit: number
  page: number
  pages: number
}

/** The changes, newest first, a page at a time. */
export async function listOwnerChanges({
  page,
  limit = PAGE_SIZE,
}: {
  page: number
  limit?: number
}): Promise<OwnerChangePage> {
  const counted = await db
    .selectFrom('installation_owner_changes')
    .select((eb) => eb.fn.countAll<string>().as('total'))
    .executeTakeFirst()
  const total = Number(counted?.total ?? 0)
  const rows = await db
    .selectFrom('installation_owner_changes as c')
    .innerJoin('installations as i', 'i._id', 'c.installation_id')
    .innerJoin('systems as s', 's._id', 'i.system_id')
    .innerJoin('factions as f', 'f._id', 'c.faction_id')
    .leftJoin('factions as pf', 'pf._id', 'c.previous_faction_id')
    .leftJoin('users as u', 'u._id', 'c.user_id')
    .leftJoin('users as r', 'r._id', 'c.reverted_by')
    .select((eb) => [
      'c._id',
      'c.installation_id',
      'i.name as installation',
      'i.system_id',
      's.name as system',
      'c.faction_id',
      'f.name as faction',
      'c.previous_faction_id',
      'pf.name as previous_faction',
      'c.previous_source',
      'c.user_id',
      'u.username',
      'c.changed_at',
      'c.reverted_at',
      'r.username as reverted_by_username',
      sql<boolean>`${eb.ref('c.reverted_at')} IS NULL
        AND ${eb.ref('i.controlling_minor_faction_id')} = ${eb.ref('c.faction_id')}
        AND ${eb.ref('i.controlling_minor_faction_updated_at')} = ${eb.ref('c.changed_at')}
        AND ${eb.ref('i.controlling_minor_faction_source')} = 'commander'`.as('current'),
    ])
    .orderBy('c.changed_at', 'desc')
    .orderBy('c._id', 'desc')
    .limit(limit)
    .offset((page - 1) * limit)
    .execute()
  return { docs: rows, total, limit, page, pages: Math.ceil(total / limit) || 1 }
}

export type RevertResult =
  | { result: 'reverted' }
  | { result: 'not-found' }
  | { result: 'already-reverted' }
  /** a newer report (a commander's or a conflict's) has replaced this change's owner */
  | { result: 'superseded' }

/**
 * Put back what a change replaced (the earlier owner, when and what reported it), as long as the
 * installation still has the change's owner, and mark the change reverted by `userId`.
 */
export async function revertOwnerChange({
  changeId,
  userId,
}: {
  changeId: OwnerChangeId
  userId: UserId
}): Promise<RevertResult> {
  return db.transaction().execute(async (trx) => {
    const change = await trx
      .selectFrom('installation_owner_changes')
      .selectAll()
      .where('_id', '=', changeId)
      .forUpdate()
      .executeTakeFirst()
    if (!change) return { result: 'not-found' }
    if (change.reverted_at) return { result: 'already-reverted' }
    const installation = await trx
      .selectFrom('installations')
      .select([
        'controlling_minor_faction_id',
        'controlling_minor_faction_updated_at',
        'controlling_minor_faction_source',
      ])
      .where('_id', '=', change.installation_id)
      .forUpdate()
      .executeTakeFirst()
    const current =
      installation?.controlling_minor_faction_id === change.faction_id &&
      installation.controlling_minor_faction_source === 'commander' &&
      installation.controlling_minor_faction_updated_at?.getTime() === change.changed_at.getTime()
    if (!current) return { result: 'superseded' }
    await trx
      .updateTable('installations')
      .set({
        controlling_minor_faction_id: change.previous_faction_id,
        controlling_minor_faction_updated_at: change.previous_updated_at,
        controlling_minor_faction_source: change.previous_faction_id ? change.previous_source : null,
      })
      .where('_id', '=', change.installation_id)
      .execute()
    await trx
      .updateTable('installation_owner_changes')
      .set({ reverted_at: new Date(), reverted_by: userId })
      .where('_id', '=', changeId)
      .execute()
    return { result: 'reverted' }
  })
}
