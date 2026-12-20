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

import { createHash, timingSafeEqual } from 'node:crypto'

import express, { type Request } from 'express'
import { rateLimit } from 'express-rate-limit'

import { announce } from '../client.ts'
import { config } from '../config.ts'

// Discord ids ("snowflakes") are 17 to 20 digit numbers
const SNOWFLAKE = /^\d{17,20}$/

const expected = createHash('sha256').update(`Bearer ${config.http.secret}`).digest()

/** Constant-time check of the bearer token shared with the backend. */
function authorized(req: Request): boolean {
  const given = createHash('sha256')
    .update(req.get('authorization') ?? '')
    .digest()
  return timingSafeEqual(given, expected)
}

/** The id in a request body, if it has one. */
function bodyId(body: unknown): unknown {
  return typeof body === 'object' && body !== null && 'id' in body ? body.id : undefined
}

export const newMemberRouter = express.Router()

// Sign-ups are rare: this caps channel spam and guessing at the secret
newMemberRouter.use(rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false }))

// The backend calls this when a new user signs up on the website
newMemberRouter.post('/', async (req, res) => {
  if (!authorized(req)) {
    res.sendStatus(401)
    return
  }
  const id = bodyId(req.body)
  if (typeof id !== 'string' || !SNOWFLAKE.test(id)) {
    res.status(400).json({ message: 'id must be a Discord user id' })
    return
  }
  const announced = await announce(`User ${id} has joined Elite BGS`)
  // 503 tells the backend (which logs it) that the bot isn't configured
  res.sendStatus(announced ? 200 : 503)
})
