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

import { isObjectId, toId, type UserId } from '@elitebgs/db'

import { config } from '../config.ts'
import { PAGE_SIZES, pageSize } from '../data/pg.ts'
import { countSignedInSessions, databaseIsUp } from '../data/sessions.ts'
import { ACCESS, listUsersPage, updateUserFields, type UserFields } from '../data/users.ts'
import { checkService, type ServiceHealth } from '../modules/health/services.ts'
import { objCache } from '../modules/utilities/rediscache.ts'
import { version } from '../version.ts'

const adminAccess = 'ADMIN'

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
    const page = req.query.page
    if (page !== undefined && (typeof page !== 'string' || !/^[1-9][0-9]{0,5}$/.test(page))) {
      res.status(400).json({ message: 'page must be a positive whole number' })
      return
    }
    const limit = req.query.limit
    if (limit !== undefined && (typeof limit !== 'string' || !PAGE_SIZES.some((size) => String(size) === limit))) {
      res.status(400).json({ message: `limit must be one of ${PAGE_SIZES.join(', ')}` })
      return
    }
    const result = await listUsersPage(
      { ...(userId === null ? {} : { id: userId }), ...(beginsWith === undefined ? {} : { beginsWith }) },
      { page: page ? Number(page) : 1, limit: pageSize(limit) },
    )
    res.status(200).json(result)
  } catch (err) {
    next(err)
  }
})

// The health of every service, for the admin page. The other services are asked on this host,
// at the addresses in the configuration.
router.get('/health', requireAdmin, async (_req, res, next) => {
  try {
    const [database, ...services] = await Promise.all([
      databaseIsUp(),
      checkService({ name: 'EDDN listener', kind: 'eddnListener', base: config.services.eddnListener }),
      checkService({ name: 'Tick listener', kind: 'tickListener', base: config.services.tickListener }),
      checkService({ name: 'Guild bot', kind: 'guildBot', base: config.guildBot.url }),
      checkService({ name: 'MCP server', kind: 'mcp', base: config.services.mcp }),
    ])
    // Only asked of a database that answers, so a down one doesn't hold the page up
    const sessions = database ? await countSignedInSessions().catch(() => null) : null
    const backend: ServiceHealth = {
      name: 'Backend',
      status: database ? 'up' : 'unhealthy',
      details: {
        database: database ? 'up' : 'down',
        redis: objCache().status(),
        version,
        uptimeSeconds: Math.round(process.uptime()),
        signedInSessions: sessions,
      },
    }
    res.set('Cache-Control', 'no-store')
    res.status(200).json({ checkedAt: new Date().toISOString(), services: [backend, ...services] })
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
