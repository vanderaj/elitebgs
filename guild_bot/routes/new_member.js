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

const crypto = require('crypto')
const express = require('express')
const { rateLimit } = require('express-rate-limit')
const config = require('../config')
const { announce } = require('../client')

// Discord ids ("snowflakes") are 17 to 20 digit numbers
const SNOWFLAKE = /^\d{17,20}$/

const expected = crypto.createHash('sha256').update(`Bearer ${config.http.secret}`).digest()

/** Constant-time check of the bearer token shared with the backend. */
function authorized(req) {
  const given = crypto
    .createHash('sha256')
    .update(req.get('authorization') ?? '')
    .digest()
  return crypto.timingSafeEqual(given, expected)
}

let router = express.Router()

// Sign-ups are rare: this caps channel spam and guessing at the secret
router.use(rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false }))

// The backend calls this when a new user signs up on the website
router.post('/', async (req, res) => {
  if (!authorized(req)) return res.sendStatus(401)
  const id = req.body?.id
  if (typeof id !== 'string' || !SNOWFLAKE.test(id))
    return res.status(400).json({ message: 'id must be a Discord user id' })
  const announced = await announce(`User ${id} has joined Elite BGS`)
  // 503 tells the backend (which logs it) that the bot isn't configured
  res.sendStatus(announced ? 200 : 503)
})

module.exports = router
