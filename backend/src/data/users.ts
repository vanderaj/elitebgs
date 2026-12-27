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

// Website accounts: users signed in with Discord, and what they monitor.

import { sql } from 'kysely'

import {
  json,
  type Access,
  type FactionId,
  type MonitoredItem,
  type StationId,
  type SupportedFaction,
  type SystemId,
  type UserId,
  type UserRow,
} from '@elitebgs/db'

import { db } from '../db.ts'
import { startsWith } from './pg.ts'

export { ACCESS, type Access, type MonitoredItem, type SupportedFaction } from '@elitebgs/db'

/** A website account, signed in with Discord. */
export type UserRecord = UserRow

/** The Discord profile fields stored with a user. */
export interface UserProfile {
  id: string
  username: string
  discriminator: string
  avatar?: string | null
}

/** A new user: the profile and an access level. */
export type NewUser = UserProfile & { access: Access }

/** The user with this Discord id, or null. */
export async function findUserByDiscordId(discordId: string): Promise<UserRecord | null> {
  return (await db.selectFrom('users').selectAll().where('id', '=', discordId).executeTakeFirst()) ?? null
}

/** Update an existing user's Discord profile fields (an undefined avatar is left as it is). */
export async function updateUserProfile(discordId: string, profile: UserProfile): Promise<void> {
  await db
    .updateTable('users')
    .set({
      username: profile.username,
      discriminator: profile.discriminator,
      ...(profile.avatar === undefined ? {} : { avatar: profile.avatar }),
    })
    .where('id', '=', discordId)
    .execute()
}

/** Create the user (or overwrite the profile and access of the one with this Discord id). */
export async function createUser(user: NewUser): Promise<void> {
  const profile = {
    username: user.username,
    discriminator: user.discriminator,
    avatar: user.avatar ?? null,
    access: user.access,
  }
  await db
    .insertInto('users')
    .values({ id: user.id, ...profile })
    .onConflict((conflict) => conflict.column('id').doUpdateSet(profile))
    .execute()
}

/** Set the PowerPlay power the user has pledged to, or null for none. Answers whether the user exists. */
export async function setPower(userId: UserId, power: string | null): Promise<boolean> {
  const result = await db.updateTable('users').set({ power }).where('_id', '=', userId).executeTakeFirst()
  return result.numUpdatedRows > 0n
}

/**
 * Replace the factions a user's squadron supports and works against. The caller checks the
 * limits and that no faction is on both lists. Answers whether the user exists.
 */
export async function setSquadron(
  userId: UserId,
  supported: SupportedFaction[],
  enemies: MonitoredItem<FactionId>[],
): Promise<boolean> {
  const result = await db
    .updateTable('users')
    .set({ supported_factions: json(supported), enemy_factions: json(enemies) })
    .where('_id', '=', userId)
    .executeTakeFirst()
  return result.numUpdatedRows > 0n
}

/** A page of users as the admin page reads it. */
export interface UsersPage {
  docs: UserRecord[]
  total: number
  limit: number
  page: number
  pages: number
}

const USERS_PER_PAGE = 10

/**
 * One page of users for the admin page: by record id, or by a prefix of the username or
 * Discord id (case-insensitive).
 */
export async function listUsersPage(filter: { id?: UserId; beginsWith?: string }, page: number): Promise<UsersPage> {
  let query = db.selectFrom('users')
  if (filter.id) query = query.where('_id', '=', filter.id)
  if (filter.beginsWith) {
    const prefix = startsWith(filter.beginsWith.toLowerCase())
    query = query.where((eb) => eb.or([eb(eb.fn('lower', ['username']), 'like', prefix), eb('id', 'like', prefix)]))
  }
  const counted = await query.select((eb) => eb.fn.countAll<string>().as('total')).executeTakeFirst()
  const total = Number(counted?.total ?? 0)
  const docs = await query
    .selectAll()
    .orderBy('_id')
    .limit(USERS_PER_PAGE)
    .offset((page - 1) * USERS_PER_PAGE)
    .execute()
  return { docs, total, limit: USERS_PER_PAGE, page, pages: Math.ceil(total / USERS_PER_PAGE) || 1 }
}

/** The fields the admin page may set on a user. */
export interface UserFields {
  username?: string
  discriminator?: string
  avatar?: string
  access?: Access
  factions?: MonitoredItem<FactionId>[]
  systems?: MonitoredItem<SystemId>[]
  stations?: MonitoredItem<StationId>[]
}

const USER_FIELDS = [
  'username',
  'discriminator',
  'avatar',
  'access',
  'factions',
  'systems',
  'stations',
] as const satisfies readonly (keyof UserFields)[]

/**
 * Set fields of a user record, and clear others (the admin page's edit). A cleared list is
 * empty, a cleared access level NORMAL, a cleared text field null.
 */
export async function updateUserFields(userId: UserId, set: UserFields, unset: (keyof UserFields)[]): Promise<void> {
  // Column names come only from this list, never from the caller's keys
  const values: Record<string, unknown> = {}
  for (const field of USER_FIELDS) {
    const isList = field === 'factions' || field === 'systems' || field === 'stations'
    if (unset.includes(field)) values[field] = isList ? '[]' : field === 'access' ? 'NORMAL' : null
    else if (Object.hasOwn(set, field) && set[field] !== undefined)
      values[field] = isList ? json(set[field]) : set[field]
  }
  if (Object.keys(values).length === 0) return
  await db.updateTable('users').set(values).where('_id', '=', userId).execute()
}

/** Add factions or systems to what a user monitors (those already there are left alone). */
export async function addMonitored(
  userId: UserId,
  list: 'factions' | 'systems',
  items: MonitoredItem<FactionId | SystemId>[],
): Promise<void> {
  if (items.length === 0) return
  const column = sql.ref(list)
  await db
    .updateTable('users')
    .set({
      [list]: sql`${column} || coalesce((select jsonb_agg(item) from jsonb_array_elements(${json(items)}::jsonb) as item
                                         where not ${column} @> jsonb_build_array(item)), '[]'::jsonb)`,
    })
    .where('_id', '=', userId)
    .execute()
}

/** Stop a user monitoring a faction or system (by the faction's or system's id). */
export async function removeMonitored(
  userId: UserId,
  list: 'factions' | 'systems',
  id: FactionId | SystemId,
): Promise<void> {
  const column = sql.ref(list)
  await db
    .updateTable('users')
    .set({
      [list]: sql`coalesce((select jsonb_agg(item) from jsonb_array_elements(${column}) as item
                             where item->>'id' <> ${id}), '[]'::jsonb)`,
    })
    .where('_id', '=', userId)
    .execute()
}

/**
 * Set the systems a user hides of a faction they monitor (replacing the earlier list; an empty
 * list shows them all). Returns false when the user doesn't monitor that faction.
 */
export async function setHiddenSystems(userId: UserId, factionId: FactionId, systemIds: SystemId[]): Promise<boolean> {
  const updated = await db
    .updateTable('users')
    .set({
      factions: sql`(select jsonb_agg(case when item->>'id' = ${factionId}
                                         then ${systemIds.length ? sql`item || jsonb_build_object('hidden_systems', ${json(systemIds)}::jsonb)` : sql`item - 'hidden_systems'`}
                                         else item end order by n)
                       from jsonb_array_elements(factions) with ordinality as e(item, n))`,
    })
    .where('_id', '=', userId)
    .where(sql<boolean>`factions @> ${json([{ id: factionId }])}::jsonb`)
    .executeTakeFirst()
  return Number(updated.numUpdatedRows) > 0
}

/** Delete a user record; returns it, or null when there was none. */
export async function deleteUser(userId: UserId): Promise<UserRecord | null> {
  return (await db.deleteFrom('users').where('_id', '=', userId).returningAll().executeTakeFirst()) ?? null
}
