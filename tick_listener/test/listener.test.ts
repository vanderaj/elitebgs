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

import { createServer, type Server as HttpServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'

import { databaseSettings, postgresEnv } from '@elitebgs/db'
import { freshSchema } from '@elitebgs/db/testing'
import { Server } from 'socket.io'
import type { Socket } from 'socket.io-client'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { loadEnv } from '../../shared/load-env.js'
import type * as TicksModule from '../src/data/ticks.ts'
import type * as DbModule from '../src/db.ts'
import type * as ListenerModule from '../src/listener.ts'

const TEST_SCHEMA = 'test_tick_listener'

// The modules read their configuration when imported, so they are loaded once the test
// environment is set up (in beforeAll)
// (type-only imports above are erased: they load nothing)
type Listener = typeof ListenerModule
type Ticks = typeof TicksModule
type Db = typeof DbModule

// A stand-in for tick.edcd.io: socket.io for live ticks, /api/ticks for the history.
let history: unknown = []
let httpServer: HttpServer
let ioServer: Server
let listener: Listener
let ticks: Ticks
let db: Db
let socket: Socket | undefined

async function waitFor(check: () => boolean | Promise<boolean>, timeoutMs = 10000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error('Timed out waiting')
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

async function storedTimes(): Promise<string[]> {
  return (await ticks.listTickTimes()).map((time) => time.toISOString())
}

beforeAll(async () => {
  httpServer = createServer((req, res) => {
    if (req.url === '/api/ticks') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(history))
    } else {
      res.writeHead(404).end()
    }
  })
  ioServer = new Server(httpServer)
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve))

  loadEnv(path.join(import.meta.dirname, '..'))
  process.env.POSTGRES_SCHEMA = TEST_SCHEMA
  process.env.BUGSNAG_ENABLED = 'false'
  process.env.TICK_URL = `http://127.0.0.1:${String((httpServer.address() as AddressInfo).port)}/`

  const env = z.object(postgresEnv).parse(process.env)
  const setup = await freshSchema({ ...databaseSettings(env, 'elitebgs-tick-test'), schema: TEST_SCHEMA })
  await setup.close()

  db = await import('../src/db.ts')
  if (!(await db.connectDb())) throw new Error('Could not use the test schema')
  ticks = await import('../src/data/ticks.ts')
  await ticks.resetTicks()
  listener = await import('../src/listener.ts')
})

afterAll(async () => {
  socket?.close()
  await ioServer.close()
  await db.closeDb()
})

describe('parseTick', () => {
  const now = Date.parse('2026-12-20T00:00:00Z')

  it('accepts tick.edcd.io timestamps', () => {
    expect(listener.parseTick('2026-12-19T17:54:07+00:00', now)?.toISOString()).toBe('2026-12-19T17:54:07.000Z')
  })

  it('rejects anything that is not a plausible tick time', () => {
    for (const value of [
      undefined,
      null,
      42,
      { $gt: '' },
      ['2026-12-19T17:54:07+00:00'],
      'not a date',
      '2026-12-19T17:54:07+00:00'.padEnd(100, ' '),
      '2010-01-01T00:00:00Z', // before Elite Dangerous existed
      '2026-12-20T02:00:00Z', // two hours in the future
    ]) {
      expect(listener.parseTick(value, now)).toBeNull()
    }
  })
})

describe('backfill', () => {
  beforeEach(() => ticks.resetTicks())

  it('stores the valid ticks from the history once', async () => {
    history = [
      { TIME: '2026-12-18T20:00:00+00:00' },
      { TIME: '2026-12-19T09:44:28+00:00' },
      { TIME: '2026-12-19T09:44:28+00:00' }, // duplicate
      { TIME: 'garbage' },
      { NOT_TIME: 'x' },
      null,
    ]
    expect(await listener.backfill()).toBe(2)
    expect(await listener.backfill()).toBe(0)
    expect(await storedTimes()).toEqual(['2026-12-18T20:00:00.000Z', '2026-12-19T09:44:28.000Z'])
  })

  it('fails loudly when the history is not a list', async () => {
    history = { TIME: '2026-12-19T09:44:28+00:00' }
    await expect(listener.backfill()).rejects.toThrow(/not an array/)
  })
})

describe('live connection', () => {
  it('stores live ticks, ignores bad ones, and backfills after reconnecting', async () => {
    await ticks.resetTicks()
    history = [{ TIME: '2026-12-18T20:00:00+00:00' }]
    // Like tick.edcd.io: send the latest tick to every client that connects
    ioServer.on('connection', (s) => s.send('2026-12-19T09:44:28+00:00'))

    socket = listener.start()
    await waitFor(() => listener.status.connected)
    await waitFor(async () => (await storedTimes()).length === 2)
    expect(await storedTimes()).toEqual(['2026-12-18T20:00:00.000Z', '2026-12-19T09:44:28.000Z'])

    // A new tick, and a junk one
    ioServer.send('2026-12-19T17:54:07+00:00')
    ioServer.send('{"$gt": ""}')
    await waitFor(async () => (await storedTimes()).length === 3)
    expect(listener.status.lastTickAt?.toISOString()).toBe('2026-12-19T17:54:07.000Z')

    // Drop the connection; a tick happens while we're away; socket.io reconnects and the
    // listener backfills it from the history.
    history = [
      { TIME: '2026-12-18T20:00:00+00:00' },
      { TIME: '2026-12-19T17:54:07+00:00' },
      { TIME: '2026-12-19T23:10:00+00:00' },
    ]
    for (const s of ioServer.sockets.sockets.values()) s.conn.close()
    await waitFor(() => listener.status.reconnects === 1)
    await waitFor(async () => (await storedTimes()).length === 4)
    expect(await storedTimes()).toEqual([
      '2026-12-18T20:00:00.000Z',
      '2026-12-19T09:44:28.000Z',
      '2026-12-19T17:54:07.000Z',
      '2026-12-19T23:10:00.000Z',
    ])
  })
})
