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

'use strict'

// Website accounts: users signed in with Discord, and what they monitor.

const _ = require('lodash')

const usersModel = require('../models/ebgs_users')

/** The user with this Discord id, or null. */
async function findUserByDiscordId(discordId) {
  return usersModel.findOne({ id: discordId }).lean()
}

/** Update an existing user's Discord profile fields. */
async function updateUserProfile(discordId, profile) {
  await usersModel.findOneAndUpdate({ id: discordId }, profile, { upsert: false, runValidators: true })
}

/** Create the user (or overwrite the one with this Discord id). */
async function createUser(user) {
  await usersModel.findOneAndUpdate({ id: user.id }, user, { upsert: true, runValidators: true })
}

/**
 * One page of users for the admin page: by record id, or by a prefix of the username or
 * Discord id (case-insensitive).
 *
 * @param {{ id?: string, beginsWith?: string }} filter
 * @param {number} page
 */
async function listUsersPage(filter, page) {
  const query = {}
  if (filter.id) query._id = filter.id
  if (filter.beginsWith) {
    const prefix = new RegExp(`^${_.escapeRegExp(filter.beginsWith.toLowerCase())}`, 'i')
    query.$or = [{ username: { $regex: prefix } }, { id: { $regex: prefix } }]
  }
  return usersModel.paginate(query, {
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
}

/**
 * Set and remove fields of a user record (the admin page's edit).
 *
 * @param {string} userId the record id
 * @param {Record<string, unknown>} set
 * @param {string[]} unset
 */
async function updateUserFields(userId, set, unset) {
  const update = {}
  if (!_.isEmpty(set)) update.$set = set
  if (unset.length > 0) update.$unset = Object.fromEntries(unset.map((field) => [field, 1]))
  await usersModel.findOneAndUpdate({ _id: userId }, update, { upsert: false, runValidators: true })
}

/**
 * Add factions or systems to what a user monitors (those already there are left alone).
 *
 * @param {'factions' | 'systems'} list
 * @param {{ id: unknown, name: string, name_lower: string }[]} items
 */
async function addMonitored(userId, list, items) {
  await usersModel.findOneAndUpdate(
    { _id: userId },
    { $addToSet: { [list]: { $each: items } } },
    { upsert: false, runValidators: true },
  )
}

/**
 * Stop a user monitoring a faction or system.
 *
 * @param {'factions' | 'systems'} list
 * @param {string} id the faction's or system's id
 */
async function removeMonitored(userId, list, id) {
  await usersModel.findOneAndUpdate(
    { _id: userId },
    { $pull: { [list]: { id } } },
    { upsert: false, runValidators: true },
  )
}

/** Delete a user record; returns it, or null when there was none. */
async function deleteUser(userId) {
  return usersModel.findByIdAndDelete(userId).lean()
}

module.exports = {
  findUserByDiscordId,
  updateUserProfile,
  createUser,
  listUsersPage,
  updateUserFields,
  addMonitored,
  removeMonitored,
  deleteUser,
}
