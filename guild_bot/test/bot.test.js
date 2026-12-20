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

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const path = require('path')
const request = require('supertest')

const root = path.join(__dirname, '..', '..')
const botDir = path.join(__dirname, '..')
const { loadEnv } = require(path.join(root, 'shared', 'load-env'))

const TEST_DB = 'elite_bgs_test_guild'
const SECRET = 'test-secret-'.padEnd(40, 'x')
const GUILD = '111111111111111111'
const CHANNEL = '222222222222222222'
const ROLE = '333333333333333333'
const USER = '444444444444444444'

let app
let bot
let mongoose
let db
let channel

beforeAll(async () => {
  loadEnv(botDir)
  const url = new URL(process.env.MONGO_URL)
  url.pathname = `/${TEST_DB}`
  process.env.MONGO_URL = url.toString()
  process.env.BUGSNAG_ENABLED = 'false'
  process.env.GUILD_BOT_SECRET = SECRET
  process.env.DISCORD_BOT_TOKEN = 'not-used-the-tests-never-log-in'

  mongoose = require(path.join(botDir, 'node_modules', 'mongoose'))
  app = require(path.join(botDir, 'server'))
  bot = require(path.join(botDir, 'client'))
  await new Promise((resolve, reject) => {
    if (mongoose.connection.readyState === 1) return resolve()
    mongoose.connection.once('connected', resolve)
    mongoose.connection.once('error', reject)
  })
  db = mongoose.connection.db
  if (db.databaseName !== TEST_DB) throw new Error('Refusing to run outside the test database')
})

afterAll(async () => {
  await mongoose?.connection.close()
})

beforeEach(async () => {
  vi.restoreAllMocks()
  await db.collection('configs').deleteMany({})
  await db.collection('ebgsusers').deleteMany({})
  await db.collection('configs').insertOne({ guild_id: GUILD, admin_channel_id: CHANNEL, user_role_id: ROLE })
  // Stand-in for the Discord admin channel
  channel = { guildId: GUILD, isTextBased: () => true, send: vi.fn(async () => ({})) }
  vi.spyOn(bot.client.channels, 'fetch').mockImplementation(async (id) => (id === CHANNEL ? channel : null))
})

const post = (body, auth = `Bearer ${SECRET}`) => {
  const req = request(app).post('/new-member')
  if (auth) req.set('Authorization', auth)
  return req.send(body)
}

describe('POST /new-member', () => {
  it('announces a new website user in the admin channel, without mentions', async () => {
    const res = await post({ id: USER })
    expect(res.status).toBe(200)
    expect(channel.send).toHaveBeenCalledWith({
      content: `User ${USER} has joined Elite BGS`,
      allowedMentions: { parse: [] },
    })
  })

  it('needs the shared secret', async () => {
    expect((await post({ id: USER }, null)).status).toBe(401)
    expect((await post({ id: USER }, 'Bearer wrong')).status).toBe(401)
    expect((await post({ id: USER }, SECRET)).status).toBe(401)
    expect(channel.send).not.toHaveBeenCalled()
  })

  it('accepts only a Discord user id', async () => {
    for (const id of ['@everyone', `${USER} @here`, 123456789, { $gt: '' }, '12', undefined]) {
      expect((await post({ id })).status).toBe(400)
    }
    expect((await post('not json')).status).toBe(400)
    expect(channel.send).not.toHaveBeenCalled()
  })

  it('answers 503 when the Discord settings are not configured', async () => {
    await db.collection('configs').updateOne({}, { $set: { admin_channel_id: '' } })
    expect((await post({ id: USER })).status).toBe(503)
    expect(channel.send).not.toHaveBeenCalled()
  })

  it('fails, without sending, when the channel is in another guild', async () => {
    channel.guildId = '999999999999999999'
    expect((await post({ id: USER })).status).toBe(500)
    expect(channel.send).not.toHaveBeenCalled()
  })
})

describe('POST /new-member rate limit', () => {
  // Runs after the other /new-member tests, which stay well under the limit
  it('refuses callers who go over the limit', async () => {
    const statuses = []
    for (let i = 0; i < 40; i++) statuses.push((await post({ id: USER }, 'Bearer wrong')).status)
    expect(statuses).toContain(429)
  })
})

describe('a member joins the Discord server', () => {
  const member = (guildId = GUILD) => ({ id: USER, guild: { id: guildId }, roles: { add: vi.fn(async () => {}) } })

  it('gets the user role, and the admins learn whether they are registered', async () => {
    const m = member()
    await bot.onGuildMemberAdd(m)
    expect(m.roles.add).toHaveBeenCalledWith(ROLE)
    expect(channel.send.mock.calls[0][0].content).toBe(`Unregistered user ${USER} has joined`)

    await db.collection('ebgsusers').insertOne({ id: USER, username: 'cmdr', access: 'NORMAL' })
    await bot.onGuildMemberAdd(member())
    expect(channel.send.mock.calls[1][0].content).toBe(`Registered user ${USER} has joined`)
  })

  it('ignores joins in other guilds', async () => {
    const m = member('999999999999999999')
    await bot.onGuildMemberAdd(m)
    expect(m.roles.add).not.toHaveBeenCalled()
    expect(channel.send).not.toHaveBeenCalled()
  })
})

describe('GET /health', () => {
  it('is unhealthy until the bot has logged in to Discord', async () => {
    const res = await request(app).get('/health')
    expect(res.status).toBe(503)
    expect(res.body).toEqual({ healthy: false, user: null })
  })
})
