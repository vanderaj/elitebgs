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

import express, { type Request, type Response } from 'express'

import { toId, type FactionId, type SystemId, type UserId } from '@elitebgs/db'

import { config } from '../../config.ts'
import { findFactionName, findFactionNames } from '../../data/factions.ts'
import { endSessionsOf } from '../../data/sessions.ts'
import { findSystemName } from '../../data/systems.ts'
import {
  type MonitoredItem,
  addMonitored,
  deleteUser,
  removeMonitored,
  setHiddenSystems,
  setPower,
  setSquadron,
  type SupportedFaction,
} from '../../data/users.ts'
import { isPower } from '../../modules/bgs/powerplay.ts'
import { logger } from '../../log.ts'

const bannedAccess = 'BANNED'
const adminAccess = 'ADMIN'

export const router = express.Router()

router.get('/', (req, res) => {
  if (req.user) {
    res.send(req.user)
  } else {
    res.send({})
  }
})

// Everything below changes the logged-in user's account.
router.use((req, res, next) => {
  if (!req.user) {
    res.status(401).send(false)
    return
  }
  // A banned account can't change what it monitors, but can still delete itself
  if (req.user.access === bannedAccess && req.path !== '/delete') {
    res.status(403).send(false)
    return
  }
  next()
})

/** Report an error without sending a second response; the client gets `false`. */
function fail(req: Request, res: Response, err: unknown): void {
  logger.error({ err }, 'account request failed')
  req.bugsnag?.notify(err instanceof Error ? err : new Error(String(err)))
  res.send(false)
}

/** A comma-separated list of ids from a request body field; empty when it isn't a string. */
function arrayfy(requestParam: unknown): string[] {
  if (typeof requestParam !== 'string') {
    return []
  }
  // Split on plain commas and trim: a regex like /\s*,\s*/ is quadratic on long runs of spaces.
  return requestParam
    .split(',')
    .map((element) => element.trim())
    .filter((element) => element !== '')
}

// The most ids one request may add: the website sends one at a time
const MAX_MONITOR_IDS = 100

/** POST handler adding factions or systems (by id, comma-separated) to what the user monitors. */
function monitor(list: 'factions' | 'systems') {
  const find = list === 'factions' ? findFactionName : findSystemName
  const missing = list === 'factions' ? 'Faction not present' : 'System not present'
  return async (req: Request, res: Response) => {
    const user = req.user
    if (!user) return
    try {
      const body = req.body as Record<string, unknown> | undefined
      const ids = arrayfy(body?.[list])
      // A body that names no id (or too many) is a mistake, not a request to add nothing
      if (ids.length === 0 || ids.length > MAX_MONITOR_IDS) {
        res.send(false)
        return
      }
      const newItems: MonitoredItem<FactionId | SystemId>[] = []
      await Promise.all(
        ids
          .filter((id) => user[list].findIndex((element) => element.id === id) === -1)
          .map(async (id) => {
            const found = await find(id)
            if (!found) throw new Error(missing)
            newItems.push({ id: found._id, name: found.name, name_lower: found.name_lower })
          }),
      )
      await addMonitored(user._id, list, newItems)
      res.send(true)
    } catch (err) {
      fail(req, res, err)
    }
  }
}

/** DELETE handler: stop monitoring the faction or system named by `param` in the query. */
function unmonitor(list: 'factions' | 'systems', param: 'faction' | 'system') {
  return async (req: Request, res: Response) => {
    const user = req.user
    if (!user) return
    try {
      const raw = req.query[param]
      // Only a single value can name the entry; anything else matches none
      const id = typeof raw === 'string' ? toId<FactionId | SystemId>(raw) : null
      if (id !== null) {
        await removeMonitored(user._id, list, id)
      }
      res.send(true)
    } catch (err) {
      fail(req, res, err)
    }
  }
}

// The most systems one monitored faction may hide: the biggest factions are in about 1,500
const MAX_HIDDEN_SYSTEMS = 3000

/**
 * PUT handler: the systems of a monitored faction to hide on the website, replacing the earlier
 * list. Body `{ faction: id, systems: [id, ...] }`; an empty list shows them all.
 */
router.put('/monitor/factions/hidden', async (req, res) => {
  const user = req.user
  if (!user) return
  try {
    const body = req.body as Record<string, unknown> | undefined
    const factionId = typeof body?.faction === 'string' ? toId<FactionId>(body.faction) : null
    const raw = body?.systems
    if (factionId === null || !Array.isArray(raw) || raw.length > MAX_HIDDEN_SYSTEMS) {
      res.send(false)
      return
    }
    const ids = raw.map((id) => (typeof id === 'string' ? toId<SystemId>(id) : null))
    if (ids.some((id) => id === null)) {
      res.send(false)
      return
    }
    res.send(await setHiddenSystems(user._id, factionId, [...new Set(ids as SystemId[])]))
  } catch (err) {
    fail(req, res, err)
  }
})

/** PUT handler: the PowerPlay power the user pledges to. Body `{ power: name }`, or `{ power: null }` for none. */
router.put('/power', async (req, res) => {
  const user = req.user
  if (!user) return
  try {
    const body = req.body as Record<string, unknown> | undefined
    const power = body?.power
    if (power !== null && !isPower(power)) {
      res.send(false)
      return
    }
    res.send(await setPower(user._id, power))
  } catch (err) {
    fail(req, res, err)
  }
})

// Squadron planning: a primary faction and this many more supported, and this many worked against
export const MAX_SUPPORTED = 10
export const MAX_ENEMIES = 10

/** A list of faction ids from a request body, deduplicated; null when it isn't one or is too long. */
function factionIds(raw: unknown, max: number): FactionId[] | null {
  if (!Array.isArray(raw) || raw.length > max) return null
  const ids = raw.map((id) => (typeof id === 'string' ? toId<FactionId>(id) : null))
  if (ids.some((id) => id === null)) return null
  return [...new Set(ids as FactionId[])]
}

/**
 * PUT handler: the factions the user's squadron supports and works against, replacing the
 * earlier lists. Body `{ primary: id | null, supported: [id, ...], enemies: [id, ...] }`. A
 * faction can't be on both sides, so a supported faction is never given harmful suggestions.
 */
router.put('/squadron', async (req, res) => {
  const user = req.user
  if (!user) return
  try {
    const body = req.body as Record<string, unknown> | undefined
    const rawPrimary = body?.primary
    const primary = typeof rawPrimary === 'string' ? toId<FactionId>(rawPrimary) : null
    const supported = factionIds(body?.supported, MAX_SUPPORTED)
    const enemies = factionIds(body?.enemies, MAX_ENEMIES)
    if ((rawPrimary !== null && primary === null) || supported === null || enemies === null) {
      res.send(false)
      return
    }
    // The primary faction is listed once, ahead of the others
    const allSupported = primary === null ? supported : [primary, ...supported.filter((id) => id !== primary)]
    if (allSupported.length > MAX_SUPPORTED + 1 || enemies.some((id) => allSupported.includes(id))) {
      res.send(false)
      return
    }
    const found = new Map((await findFactionNames([...allSupported, ...enemies])).map((f) => [f._id, f]))
    const item = (id: FactionId) => {
      const faction = found.get(id)
      return faction ? { id: faction._id, name: faction.name, name_lower: faction.name_lower } : null
    }
    const supportedItems = allSupported.map(item)
    const enemyItems = enemies.map(item)
    if (supportedItems.includes(null) || enemyItems.includes(null)) {
      res.send(false)
      return
    }
    const withPrimary = (supportedItems as SupportedFaction[]).map((f) =>
      f.id === primary ? { ...f, primary: true as const } : f,
    )
    res.send(await setSquadron(user._id, withPrimary, enemyItems as MonitoredItem<FactionId>[]))
  } catch (err) {
    fail(req, res, err)
  }
})

router.post('/monitor/factions', monitor('factions'))
router.post('/monitor/systems', monitor('systems'))
router.delete('/monitor/factions', unmonitor('factions', 'faction'))
router.delete('/monitor/systems', unmonitor('systems', 'system'))

router.delete('/delete', async (req, res) => {
  const user = req.user
  const userid = req.query.userid
  if (!user || typeof userid !== 'string' || !(user._id === userid || user.access === adminAccess)) {
    res.status(403).send(false)
    return
  }
  const userId = toId<UserId>(userid)
  if (userId === null) {
    res.send(false)
    return
  }
  try {
    const deleted = await deleteUser(userId)
    if (!deleted) {
      res.send(false)
      return
    }
    // End every session of the deleted account, on every device, so none is left holding its
    // Discord id
    await endSessionsOf(deleted.id)
    if (user._id === userid) {
      // This session's record is gone: drop it here too, so it isn't saved back
      req.session.destroy(() => {
        res.clearCookie(config.sessionCookie.name, {
          path: '/',
          httpOnly: true,
          sameSite: 'lax',
          secure: config.sessionCookie.secure,
        })
        res.send(true)
      })
      return
    }
    res.send(true)
  } catch (err) {
    fail(req, res, err)
  }
})
