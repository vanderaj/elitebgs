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

// The HTTP side, on a real port: /health, DNS rebinding protection, limits, and the client IP
// passed to the API.

import { request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { afterEach, describe, expect, it } from 'vitest'

import { createApp, type AppOptions } from '../src/app.ts'
import { serverFactory } from '../src/mcp.ts'
import { fakeApi, logger, page } from './helpers.ts'

let server: Server | undefined

afterEach(async () => {
  const running = server
  server = undefined
  if (running) await new Promise((resolve) => running.close(resolve))
})

async function start(api: ReturnType<typeof fakeApi>, options: Partial<AppOptions> = {}) {
  const { app } = createApp({
    createServer: serverFactory({ apiUrl: 'http://api.test', logger, fetch: api.fetch }),
    logger,
    publicHost: 'bgs.example.org',
    trustProxy: 'loopback',
    rateLimit: 100,
    concurrency: 10,
    checkApi: () => Promise.resolve(true),
    ...options,
  })
  server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server?.once('listening', resolve))
  return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`
}

// A JSON-RPC request as a client would POST it
function post(base: string, headers: Record<string, string> = {}) {
  return fetch(`${base}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
  })
}

// fetch drops a Host header it is given, so this sends one with node:http
function postWithHost(base: string, host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request(`${base}/mcp`, {
      method: 'POST',
      headers: { host, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    })
    req.on('response', (res) => {
      res.resume()
      resolve(res.statusCode ?? 0)
    })
    req.on('error', reject)
    req.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }))
  })
}

async function client(base: string, headers: Record<string, string> = {}) {
  const c = new Client({ name: 'test', version: '1.0.0' })
  await c.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers } }))
  return c
}

describe('/health', () => {
  it('is healthy while the API answers', async () => {
    const base = await start(fakeApi({}))
    const response = await fetch(`${base}/health`)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ healthy: true, api: 'up' })
  })

  it('answers 503 when the API does not', async () => {
    const base = await start(fakeApi({}), { checkApi: () => Promise.reject(new Error('down')) })
    expect((await fetch(`${base}/health`)).status).toBe(503)
  })
})

describe('/mcp', () => {
  it('serves the tools over Streamable HTTP', async () => {
    const base = await start(fakeApi({ '/ebgs/v6/factions': () => page([]) }))
    const c = await client(base)
    const { tools } = await c.listTools()
    expect(tools.length).toBeGreaterThan(5)
    await c.close()
  })

  it("refuses a Host or Origin other than the site's or localhost (DNS rebinding)", async () => {
    const base = await start(fakeApi({}))
    expect(await postWithHost(base, 'evil.example')).toBe(403)
    expect(await postWithHost(base, 'bgs.example.org')).not.toBe(403)
    expect((await post(base, { origin: 'https://evil.example' })).status).toBe(403)
    expect((await post(base, { origin: 'https://bgs.example.org' })).status).not.toBe(403)
  })

  it('passes the client IP from a trusted proxy to the API, and only from one', async () => {
    const api = fakeApi({ '/ebgs/v6/factions': () => page([]) })
    let base = await start(api)
    let c = await client(base, { 'x-forwarded-for': '203.0.113.9' })
    await c.callTool({ name: 'search_factions', arguments: { name: 'gaia' } })
    expect(api.requests.find((r) => r.path === '/ebgs/v6/factions')?.headers.get('x-forwarded-for')).toBe('203.0.113.9')
    await c.close()
    await new Promise((resolve) => server?.close(resolve))

    // Not behind a trusted proxy: the header is the client's own claim, so the API gets the peer
    api.requests.length = 0
    base = await start(api, { trustProxy: false })
    c = await client(base, { 'x-forwarded-for': '203.0.113.9' })
    await c.callTool({ name: 'search_factions', arguments: { name: 'gaia' } })
    expect(api.requests.find((r) => r.path === '/ebgs/v6/factions')?.headers.get('x-forwarded-for')).toBe('127.0.0.1')
    await c.close()
  })

  it('limits requests per client IP', async () => {
    const base = await start(fakeApi({}), { rateLimit: 2 })
    expect((await post(base)).status).not.toBe(429)
    expect((await post(base)).status).not.toBe(429)
    const limited = await post(base)
    expect(limited.status).toBe(429)
    expect(limited.headers.get('retry-after')).toBe('60')
  })

  it('answers 503 when it is handling as many requests as it may', async () => {
    const { promise: slow, resolve: release } = Promise.withResolvers<undefined>()
    const api = fakeApi({
      '/ebgs/v6/ticks': async () => {
        await slow
        return []
      },
    })
    const base = await start(api, { concurrency: 1 })
    const c = await client(base)
    const first = c.callTool({ name: 'get_ticks', arguments: {} })
    await new Promise((resolve) => setTimeout(resolve, 100))
    const busy = await post(base)
    expect(busy.status).toBe(503)
    release(undefined)
    await first
    await c.close()
  })
})
