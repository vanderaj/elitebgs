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

import { checkService } from '../src/modules/health/services.ts'

// A stand-in service whose /health answers as each test sets
let server: http.Server | undefined
let base = ''
let answer: { status: number; body: string; delayMs?: number } = { status: 200, body: '{}' }

beforeAll(async () => {
  const stub = http.createServer((req, res) => {
    const send = (): void => {
      if (req.url === '/health') res.writeHead(answer.status, { 'content-type': 'application/json' }).end(answer.body)
      else res.writeHead(404).end()
    }
    if (answer.delayMs) setTimeout(send, answer.delayMs)
    else send()
  })
  server = stub
  await new Promise<void>((resolve) => stub.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${String((stub.address() as { port: number }).port)}`
})

afterAll(() => {
  server?.closeAllConnections()
  server?.close()
})

const LISTENER = {
  healthy: true,
  database: 'up',
  lastMessageAt: '2026-12-23T03:30:40.329Z',
  messages: 37382,
  reconnects: 0,
  queue: {
    running: 1,
    waiting: 2,
    done: 22979,
    failed: 0,
    dropped: 0,
    maxWaiting: 41,
    maxWaitingAt: '2026-12-23T01:12:03.000Z',
  },
  rejections: { unpopulated: 1393, 'fleet-carrier': 478 },
}

describe('checkService', () => {
  it('reports a healthy service with the fields it is known to send', async () => {
    answer = { status: 200, body: JSON.stringify({ ...LISTENER, uploaderID: 'secret-ish', extra: 1 }) }
    const health = await checkService({ name: 'EDDN listener', kind: 'eddnListener', base })
    expect(health.status).toBe('up')
    expect(health.responseMs).toBeGreaterThanOrEqual(0)
    // Fields it doesn't know are left out
    expect(health.details).toEqual(LISTENER)
  })

  it('fills in the high-water mark for a listener too old to report it, keeping the rest of its queue', async () => {
    const { maxWaiting: _max, maxWaitingAt: _at, ...older } = LISTENER.queue
    answer = { status: 200, body: JSON.stringify({ ...LISTENER, queue: older }) }
    const health = await checkService({ name: 'EDDN listener', kind: 'eddnListener', base })
    expect(health.details?.queue).toEqual({ ...older, maxWaiting: 0, maxWaitingAt: null })
  })

  it('reports an unhealthy one from its 503 and still shows its details', async () => {
    answer = {
      status: 503,
      body: JSON.stringify({ healthy: false, connectedAt: null, lastTickAt: null, ticksSaved: 0, reconnects: 3 }),
    }
    const health = await checkService({ name: 'Tick listener', kind: 'tickListener', base: `${base}/` })
    expect(health.status).toBe('unhealthy')
    expect(health.details).toMatchObject({ healthy: false, reconnects: 3 })
  })

  it('replaces values of the wrong type instead of passing them on', async () => {
    answer = { status: 200, body: JSON.stringify({ healthy: true, user: { tag: '<script>' } }) }
    const health = await checkService({ name: 'Guild bot', kind: 'guildBot', base })
    expect(health.details).toEqual({ healthy: true, user: null })
  })

  it('counts a service that is slow, refuses, or answers with something else as unreachable', async () => {
    answer = { status: 200, body: JSON.stringify(LISTENER), delayMs: 500 }
    expect((await checkService({ name: 'slow', kind: 'eddnListener', base, timeoutMs: 100 })).status).toBe(
      'unreachable',
    )
    answer = { status: 200, body: '<html>not json</html>' }
    expect((await checkService({ name: 'html', kind: 'eddnListener', base })).status).toBe('unreachable')
    expect((await checkService({ name: 'gone', kind: 'eddnListener', base: 'http://127.0.0.1:1' })).status).toBe(
      'unreachable',
    )
  })

  it("reads the MCP server's API status and request counts", async () => {
    answer = {
      status: 503,
      body: JSON.stringify({
        healthy: false,
        api: 'down',
        inFlight: 0,
        requests: 12,
        busy: 1,
        limited: 'x',
        path: '/x',
      }),
    }
    const health = await checkService({ name: 'MCP server', kind: 'mcp', base })
    expect(health).toMatchObject({
      status: 'unhealthy',
      details: { healthy: false, api: 'down', inFlight: 0, requests: 12, busy: 1, limited: 0 },
    })
    expect(health.details).not.toHaveProperty('path')
  })

  it('says when a service is not configured, without asking anything', async () => {
    expect(await checkService({ name: 'Guild bot', kind: 'guildBot', base: undefined })).toEqual({
      name: 'Guild bot',
      status: 'not-configured',
    })
  })
})
