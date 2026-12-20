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
const { findFactionName } = require('../../data/factions')
const { findSystemName } = require('../../data/systems')
const { addMonitored, removeMonitored, deleteUser } = require('../../data/users')
const { endSessionsOf } = require('../../data/sessions')

const bannedAccess = 'BANNED'
// let normalAccess = 'NORMAL'
let adminAccess = 'ADMIN'

let router = express.Router()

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
    return res.status(401).send(false)
  }
  // A banned account can't change what it monitors, but can still delete itself
  if (req.user.access === bannedAccess && req.path !== '/delete') {
    return res.status(403).send(false)
  }
  next()
})

/** Report an error without sending a second response; the client gets `false`. */
function fail(req, res, err) {
  console.log(err)
  if (req.bugsnag) {
    req.bugsnag.notify(err)
  }
  res.send(false)
}

router.post('/monitor/factions', async (req, res) => {
  if (req.user) {
    try {
      let user = req.user
      let newFactions = []
      await Promise.all(
        arrayfy(req.body?.factions)
          .filter((id) => {
            return (
              user.factions.findIndex((element) => {
                return element.id.toString() === id
              }) === -1
            )
          })
          .map(async (id) => {
            const found = await findFactionName(id)
            if (found) {
              newFactions.push({
                id: found._id,
                name: found.name,
                name_lower: found.name_lower,
              })
            } else {
              throw new Error('Faction not present')
            }
          }),
      )
      await addMonitored(req.user._id, 'factions', newFactions)
      res.send(true)
    } catch (err) {
      fail(req, res, err)
    }
  }
})

router.post('/monitor/systems', async (req, res) => {
  if (req.user) {
    try {
      let user = req.user
      let newSystems = []
      await Promise.all(
        arrayfy(req.body?.systems)
          .filter((id) => {
            return (
              user.systems.findIndex((element) => {
                return element.id.toString() === id
              }) === -1
            )
          })
          .map(async (id) => {
            const found = await findSystemName(id)
            if (found) {
              newSystems.push({
                id: found._id,
                name: found.name,
                name_lower: found.name_lower,
              })
            } else {
              throw new Error('System not present')
            }
          }),
      )
      await addMonitored(req.user._id, 'systems', newSystems)
      res.send(true)
    } catch (err) {
      fail(req, res, err)
    }
  }
})

router.delete('/monitor/factions', async (req, res) => {
  if (req.user) {
    try {
      if (req.query.faction) {
        await removeMonitored(req.user._id, 'factions', req.query.faction)
      }
      res.send(true)
    } catch (err) {
      fail(req, res, err)
    }
  }
})

router.delete('/monitor/systems', async (req, res) => {
  if (req.user) {
    try {
      if (req.query.system) {
        await removeMonitored(req.user._id, 'systems', req.query.system)
      }
      res.send(true)
    } catch (err) {
      fail(req, res, err)
    }
  }
})

router.delete('/delete', async (req, res) => {
  const userid = req.query.userid
  if (typeof userid !== 'string' || !(String(req.user._id) === userid || req.user.access === adminAccess)) {
    return res.status(403).send(false)
  }
  if (!/^[a-f0-9]{24}$/i.test(userid)) {
    return res.send(false)
  }
  try {
    const deleted = await deleteUser(userid)
    if (!deleted) {
      return res.send(false)
    }
    // End every session of the deleted account, on every device, so none is left holding its
    // Discord id
    await endSessionsOf(deleted.id)
    if (String(req.user._id) === userid) {
      // This session's record is gone: drop it here too, so it isn't saved back
      req.session.destroy(() => {
        res.clearCookie('EliteBGS', { path: '/', httpOnly: true, sameSite: 'lax' })
        res.send(true)
      })
      return
    }
    res.send(true)
  } catch (err) {
    fail(req, res, err)
  }
})

let arrayfy = (requestParam) => {
  if (typeof requestParam !== 'string') {
    return []
  }
  // Split on plain commas and trim: a regex like /\s*,\s*/ is quadratic on long runs of spaces.
  return requestParam
    .split(',')
    .map((element) => element.trim())
    .filter((element) => element !== '')
}

module.exports = router
