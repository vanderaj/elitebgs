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

import lodash from 'lodash'
import type { PaginateResult } from 'mongoose'

import { type MonitoredItem, UserModel, type UserRecord } from './models.ts'

export type { MonitoredItem, UserRecord } from './models.ts'

/** The Discord profile fields stored with a user. */
export interface UserProfile {
  id: string
  username: string
  discriminator: string
  avatar?: string | null
}

/** A new user: the profile and an access level. */
export type NewUser = UserProfile & Pick<UserRecord, 'access'>

/** The user with this Discord id, or null. */
export async function findUserByDiscordId(discordId: string): Promise<UserRecord | null> {
  return UserModel.findOne({ id: discordId }).lean<UserRecord>()
}

/** Update an existing user's Discord profile fields. */
export async function updateUserProfile(discordId: string, profile: UserProfile): Promise<void> {
  await UserModel.findOneAndUpdate({ id: discordId }, profile, { upsert: false, runValidators: true })
}

/** Create the user (or overwrite the one with this Discord id). */
export async function createUser(user: NewUser): Promise<void> {
  await UserModel.findOneAndUpdate({ id: user.id }, user, { upsert: true, runValidators: true })
}

/** A page of users as the admin page reads it: { docs, total, limit, page, pages }. */
export type UsersPage = Pick<PaginateResult<UserRecord>, 'docs' | 'limit'> & {
  total: number
  page?: number
  pages: number
}

/**
 * One page of users for the admin page: by record id, or by a prefix of the username or
 * Discord id (case-insensitive).
 */
export async function listUsersPage(filter: { id?: string; beginsWith?: string }, page: number): Promise<UsersPage> {
  const query: Record<string, unknown> = {}
  if (filter.id) query._id = filter.id
  if (filter.beginsWith) {
    const prefix = new RegExp(`^${lodash.escapeRegExp(filter.beginsWith.toLowerCase())}`, 'i')
    query.$or = [{ username: { $regex: prefix } }, { id: { $regex: prefix } }]
  }
  const result = await UserModel.paginate(query, {
    lean: true,
    page,
    limit: 10,
    leanWithId: false,
    // Keep the response shape of the old mongoose-paginate plugin: { docs, total, limit, page, pages }
    customLabels: {
      totalDocs: 'total',
      totalPages: 'pages',
      pagingCounter: false,
      hasPrevPage: false,
      hasNextPage: false,
      prevPage: false,
      nextPage: false,
    },
  })
  // The custom labels rename the fields, which the plugin's types don't follow
  return result as unknown as UsersPage
}

/** Set and remove fields of a user record (the admin page's edit). */
export async function updateUserFields(userId: string, set: Record<string, unknown>, unset: string[]): Promise<void> {
  const update: { $set?: Record<string, unknown>; $unset?: Record<string, 1> } = {}
  if (!lodash.isEmpty(set)) update.$set = set
  if (unset.length > 0) update.$unset = Object.fromEntries(unset.map((field) => [field, 1] as const))
  await UserModel.findOneAndUpdate({ _id: userId }, update, { upsert: false, runValidators: true })
}

/** Add factions or systems to what a user monitors (those already there are left alone). */
export async function addMonitored(
  userId: UserRecord['_id'],
  list: 'factions' | 'systems',
  items: MonitoredItem[],
): Promise<void> {
  await UserModel.findOneAndUpdate(
    { _id: userId },
    { $addToSet: { [list]: { $each: items } } },
    { upsert: false, runValidators: true },
  )
}

/** Stop a user monitoring a faction or system (by the faction's or system's id). */
export async function removeMonitored(
  userId: UserRecord['_id'],
  list: 'factions' | 'systems',
  id: string,
): Promise<void> {
  await UserModel.findOneAndUpdate(
    { _id: userId },
    { $pull: { [list]: { id } } },
    { upsert: false, runValidators: true },
  )
}

/** Delete a user record; returns it, or null when there was none. */
export async function deleteUser(userId: string): Promise<UserRecord | null> {
  return UserModel.findByIdAndDelete(userId).lean<UserRecord>()
}
