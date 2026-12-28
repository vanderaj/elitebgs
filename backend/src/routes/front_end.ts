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

import express, { type RequestHandler } from 'express'
import lodash from 'lodash'

import { type FactionId, type InstallationId, isObjectId, type OwnerChangeId, toId, type UserId } from '@elitebgs/db'

import { listOwnerChanges, revertOwnerChange, setInstallationOwner } from '../data/installation_owners.ts'
import { PAGE_SIZES, pageSize } from '../data/pg.ts'
import { ACCESS, listUsersPage, updateUserFields, type UserFields } from '../data/users.ts'
import { healthReport } from '../modules/health/overview.ts'

const adminAccess = 'ADMIN'
const bannedAccess = 'BANNED'

export const router = express.Router()

// Fields an administrator may change on a user record. Anything else in the request is ignored.
const editableUserFields = ['username', 'discriminator', 'avatar', 'access', 'factions', 'systems', 'stations'] as const

const requireAdmin: RequestHandler = (req, res, next) => {
  if (!req.user) {
    res.status(401).json({ message: 'Not logged in' })
    return
  }
  if (req.user.access !== adminAccess) {
    res.status(403).json({ message: 'Admin access required' })
    return
  }
  next()
}

// Any logged-in user who isn't banned
const requireLogin: RequestHandler = (req, res, next) => {
  if (!req.user) {
    res.status(401).json({ message: 'Not logged in' })
    return
  }
  if (req.user.access === bannedAccess) {
    res.status(403).json({ message: 'This account is banned' })
    return
  }
  next()
}

/** The page and page size of a list query, or a message saying what is wrong with them. */
function pageQuery(query: Record<string, unknown>): { page: number; limit: number } | { message: string } {
  const { page, limit } = query
  if (page !== undefined && (typeof page !== 'string' || !/^[1-9][0-9]{0,5}$/.test(page))) {
    return { message: 'page must be a positive whole number' }
  }
  if (limit !== undefined && (typeof limit !== 'string' || !PAGE_SIZES.some((size) => String(size) === limit))) {
    return { message: `limit must be one of ${PAGE_SIZES.join(', ')}` }
  }
  return { page: page ? Number(page) : 1, limit: pageSize(limit) }
}

// A logged-in commander sets an installation's owner to one of the factions now in its system,
// since EDDN names an owner only when a conflict stakes it. Body `{ factionId }`. The change is
// recorded with who made it, for administrators.
router.put('/installations/:id/owner', requireLogin, async (req, res, next) => {
  try {
    const user = req.user
    if (!user) return
    const { id } = req.params
    const installationId = typeof id === 'string' ? toId<InstallationId>(id) : null
    const raw = (req.body as Record<string, unknown> | undefined)?.factionId
    const factionId = typeof raw === 'string' ? toId<FactionId>(raw) : null
    if (installationId === null || factionId === null) {
      res.status(400).json({ message: 'Give an installation id and a factionId' })
      return
    }
    const outcome = await setInstallationOwner({ installationId, factionId, userId: user._id })
    if (outcome.result === 'not-found') {
      res.status(404).json({ message: 'No such installation' })
    } else if (outcome.result === 'not-present') {
      res.status(400).json({ message: 'That faction is not in the installation’s system' })
    } else {
      res.status(200).json(outcome)
    }
  } catch (err) {
    next(err)
  }
})

// Commanders' owner changes, newest first, for administrators to check and revert
router.get('/installation-owner-changes', requireAdmin, async (req, res, next) => {
  try {
    const paging = pageQuery(req.query)
    if ('message' in paging) {
      res.status(400).json(paging)
      return
    }
    res.set('Cache-Control', 'no-store')
    res.status(200).json(await listOwnerChanges(paging))
  } catch (err) {
    next(err)
  }
})

// Put back the owner a change replaced, while the installation still has the change's owner
router.post('/installation-owner-changes/:id/revert', requireAdmin, async (req, res, next) => {
  try {
    const user = req.user
    if (!user) return
    const { id } = req.params
    const changeId = typeof id === 'string' ? toId<OwnerChangeId>(id) : null
    if (changeId === null) {
      res.status(400).json({ message: 'Give a change id' })
      return
    }
    const outcome = await revertOwnerChange({ changeId, userId: user._id })
    if (outcome.result === 'not-found') res.status(404).json({ message: 'No such change' })
    else if (outcome.result === 'already-reverted') res.status(409).json({ message: 'Already reverted' })
    else if (outcome.result === 'superseded') {
      res.status(409).json({ message: 'A newer report has changed the owner since' })
    } else res.status(200).json(outcome)
  } catch (err) {
    next(err)
  }
})

router.get('/users', requireAdmin, async (req, res, next) => {
  try {
    const { id, beginsWith } = req.query
    // Each parameter must be a single string: a repeated one arrives as an array
    const userId = typeof id === 'string' ? toId<UserId>(id) : null
    if (id !== undefined && userId === null) {
      res.status(400).json({ message: 'id must be a user id' })
      return
    }
    if (beginsWith !== undefined && typeof beginsWith !== 'string') {
      res.status(400).json({ message: 'beginsWith must be a single value' })
      return
    }
    const paging = pageQuery(req.query)
    if ('message' in paging) {
      res.status(400).json(paging)
      return
    }
    const result = await listUsersPage(
      { ...(userId === null ? {} : { id: userId }), ...(beginsWith === undefined ? {} : { beginsWith }) },
      paging,
    )
    res.status(200).json(result)
  } catch (err) {
    next(err)
  }
})

// The health of every service, in full, for the admin page. The other services are asked on
// this host, at the addresses in the configuration.
router.get('/health', requireAdmin, async (_req, res, next) => {
  try {
    const report = await healthReport()
    res.set('Cache-Control', 'no-store')
    res.status(200).json(report)
  } catch (err) {
    next(err)
  }
})

/** Whether a user record from the admin page has the right shape. */
function validateUser(user: Record<string, unknown>): boolean {
  const isString = (value: unknown): value is string => typeof value === 'string'
  if (!isString(user.username) || !isString(user.discriminator) || !isString(user.access)) {
    return false
  }
  if (!(ACCESS as readonly string[]).includes(user.access)) return false
  for (const list of ['factions', 'systems', 'stations']) {
    const items = user[list]
    if (items === undefined || items === null) continue
    if (!Array.isArray(items)) return false
    const valid = items.every((item: unknown) => {
      if (!item || typeof item !== 'object') return false
      const { id, name, name_lower } = item as Record<string, unknown>
      // The id names a faction, system or station record
      return (
        isString(id) && isObjectId(id) && isString(name) && isString(name_lower) && name.toLowerCase() === name_lower
      )
    })
    if (!valid) return false
  }
  return true
}

router.put('/users', requireAdmin, async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>
    const userId = typeof body._id === 'string' ? toId<UserId>(body._id) : null
    if (userId === null || !validateUser(body)) {
      res.send(false)
      return
    }
    const set: Record<string, unknown> = {}
    const unset: (keyof UserFields)[] = []
    for (const field of editableUserFields) {
      if (!Object.hasOwn(body, field)) continue
      if (body[field] === null) {
        unset.push(field)
      } else if (field === 'factions' || field === 'systems' || field === 'stations') {
        // Only the fields a monitored item has, with the id in its stored form
        set[field] = (body[field] as Record<string, string>[]).map(({ id, name, name_lower }) => ({
          id: id?.toLowerCase(),
          name,
          name_lower,
        }))
      } else {
        set[field] = body[field]
      }
    }
    if (lodash.isEmpty(set) && unset.length === 0) {
      res.send(false)
      return
    }
    await updateUserFields(userId, set, unset)
    res.send(true)
  } catch (error) {
    next(error)
  }
})
