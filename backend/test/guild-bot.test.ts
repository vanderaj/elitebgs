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

import http from 'node:http'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type * as GuildBotModule from '../src/modules/utilities/guild_bot.ts'

const SECRET = 's'.repeat(40)

// A stand-in for guild_bot that records what it receives
let server: http.Server | undefined
let received: unknown
let status = 200

beforeAll(async () => {
  const stub = http.createServer((req, res) => {
    let body = ''
    req.on('data', (chunk: Buffer) => (body += chunk.toString()))
    req.on('end', () => {
      received = {
        method: req.method,
        url: req.url,
        auth: req.headers.authorization,
        body: JSON.parse(body) as unknown,
      }
      res.writeHead(status).end()
    })
  })
  server = stub
  await new Promise<void>((resolve) => stub.listen(0, '127.0.0.1', resolve))

  process.env.ELITEBGS_SKIP_DOTENV = 'true'
  process.env.POSTGRES_URL = 'postgres://127.0.0.1:1/unused'
  process.env.SESSION_SECRET = 'x'.repeat(32)
  process.env.DISCORD_CLIENT_ID = 'id'
  process.env.DISCORD_CLIENT_SECRET = 'secret'
  process.env.GUILD_BOT_ENABLED = 'true'
  process.env.GUILD_BOT_URL = `http://127.0.0.1:${String((stub.address() as { port: number }).port)}`
  process.env.GUILD_BOT_SECRET = SECRET
})

afterAll(() => {
  server?.close()
})

// Loaded after the environment is set: config.ts reads it once
const load = (): Promise<typeof GuildBotModule> => import('../src/modules/utilities/guild_bot.ts')

describe('notifyGuildBot', () => {
  it('posts the new user id with the shared secret', async () => {
    const { notifyGuildBot } = await load()
    expect(await notifyGuildBot('444444444444444444')).toBe(true)
    expect(received).toEqual({
      method: 'POST',
      url: '/new-member',
      auth: `Bearer ${SECRET}`,
      body: { id: '444444444444444444' },
    })
  })

  it('reports a refusal without throwing, so the login carries on', async () => {
    const { notifyGuildBot } = await load()
    status = 503
    expect(await notifyGuildBot('444444444444444444')).toBe(false)
  })
})
