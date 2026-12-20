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

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const path = require('path')
const http = require('http')
const { Server } = require('socket.io')

const root = path.join(__dirname, '..', '..')
const listenerDir = path.join(__dirname, '..')
const { loadEnv } = require(path.join(root, 'shared', 'load-env'))

const TEST_DB = 'elite_bgs_test_tick'

// A stand-in for tick.edcd.io: socket.io for live ticks, /api/ticks for the history.
let history = []
let httpServer
let ioServer
let mongoose
let ticks
let listener
let socket

const waitFor = async (check, timeoutMs = 10000) => {
  const deadline = Date.now() + timeoutMs
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error('Timed out waiting')
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

const storedTimes = async () => (await ticks.find({}).sort({ time: 1 }).lean()).map((t) => t.time.toISOString())

beforeAll(async () => {
  httpServer = http.createServer((req, res) => {
    if (req.url === '/api/ticks') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(history))
    } else {
      res.writeHead(404).end()
    }
  })
  ioServer = new Server(httpServer)
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve))

  loadEnv(listenerDir)
  const url = new URL(process.env.MONGO_URL)
  url.pathname = `/${TEST_DB}`
  process.env.MONGO_URL = url.toString()
  process.env.BUGSNAG_ENABLED = 'false'
  process.env.TICK_URL = `http://127.0.0.1:${httpServer.address().port}/`

  mongoose = require(path.join(listenerDir, 'node_modules', 'mongoose'))
  require(path.join(listenerDir, 'db'))
  await new Promise((resolve, reject) => {
    if (mongoose.connection.readyState === 1) return resolve()
    mongoose.connection.once('connected', resolve)
    mongoose.connection.once('error', reject)
  })
  if (mongoose.connection.db.databaseName !== TEST_DB) throw new Error('Refusing to run outside the test database')
  ticks = require(path.join(listenerDir, 'models', 'tick_times_v5'))
  await ticks.deleteMany({})
  await ticks.init()
  listener = require(path.join(listenerDir, 'listener'))
})

afterAll(async () => {
  socket?.close()
  ioServer?.close()
  await mongoose?.connection.close()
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
  beforeEach(() => ticks.deleteMany({}))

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
    await ticks.deleteMany({})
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
    expect(listener.status.lastTickAt.toISOString()).toBe('2026-12-19T17:54:07.000Z')

    // Drop the connection; a tick happens while we're away; socket.io reconnects and the
    // listener backfills it from the history.
    history = [...history, { TIME: '2026-12-19T17:54:07+00:00' }, { TIME: '2026-12-19T23:10:00+00:00' }]
    for (const s of await ioServer.fetchSockets()) s.conn.close()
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
