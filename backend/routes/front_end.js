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

const express = require('express')
const _ = require('lodash')

const { listUsersPage, updateUserFields } = require('../data/users')

// let bannedAccess = 'BANNED'
// let normalAccess = 'NORMAL'
let adminAccess = 'ADMIN'

let router = express.Router()

// Fields an administrator may change on a user record. Anything else in the request is ignored.
const editableUserFields = ['username', 'discriminator', 'avatar', 'access', 'factions', 'systems', 'stations']

let requireAdmin = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ message: 'Not logged in' })
  }
  if (req.user.access !== adminAccess) {
    return res.status(403).json({ message: 'Admin access required' })
  }
  next()
}

router.get('/users', requireAdmin, async (req, res, next) => {
  try {
    const { id, beginsWith } = req.query
    // Each parameter must be a single string: a repeated one arrives as an array
    if (id !== undefined && (typeof id !== 'string' || !/^[a-f0-9]{24}$/i.test(id))) {
      return res.status(400).json({ message: 'id must be a user id' })
    }
    if (beginsWith !== undefined && typeof beginsWith !== 'string') {
      return res.status(400).json({ message: 'beginsWith must be a single value' })
    }
    if (req.query.page !== undefined && !/^[1-9][0-9]{0,5}$/.test(String(req.query.page))) {
      return res.status(400).json({ message: 'page must be a positive whole number' })
    }
    const page = req.query.page ? Number(req.query.page) : 1
    let result = await listUsersPage({ id, beginsWith }, page)
    res.status(200).json(result)
  } catch (err) {
    next(err)
  }
})

router.put('/users', requireAdmin, async (req, res, next) => {
  try {
    const body = req.body || {}
    if (typeof body._id !== 'string' || !/^[a-f0-9]{24}$/i.test(body._id) || !validateUser(body)) {
      return res.send(false)
    }
    const set = {}
    const unset = []
    for (const field of editableUserFields) {
      if (!Object.prototype.hasOwnProperty.call(body, field)) continue
      if (body[field] === null) {
        unset.push(field)
      } else {
        set[field] = body[field]
      }
    }
    if (_.isEmpty(set) && unset.length === 0) {
      return res.send(false)
    }
    await updateUserFields(body._id, set, unset)
    res.send(true)
  } catch (error) {
    next(error)
  }
})

let validateUser = (user) => {
  const isString = (value) => typeof value === 'string'
  if (!isString(user.username) || !isString(user.discriminator) || !isString(user.access)) {
    return false
  }
  for (const list of ['factions', 'systems', 'stations']) {
    if (user[list] === undefined || user[list] === null) continue
    if (!Array.isArray(user[list])) return false
    const valid = user[list].every(
      (item) => item && isString(item.name) && isString(item.name_lower) && item.name.toLowerCase() === item.name_lower,
    )
    if (!valid) return false
  }
  return true
}

module.exports = router
