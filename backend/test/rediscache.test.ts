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

import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { parseEnv } from 'node:util'

import express from 'express'
import request from 'supertest'
import { beforeAll, describe, expect, it, vi } from 'vitest'

import type * as RedisCacheModule from '../src/modules/utilities/rediscache.ts'

// Loaded after the environment is set: config.ts reads it once
const load = (): Promise<typeof RedisCacheModule> => import('../src/modules/utilities/rediscache.ts')

beforeAll(() => {
  process.env.ELITEBGS_SKIP_DOTENV = 'true'
  process.env.POSTGRES_URL = 'postgres://127.0.0.1:1/unused'
  process.env.SESSION_SECRET = 'x'.repeat(32)
  process.env.DISCORD_CLIENT_ID = 'id'
  process.env.DISCORD_CLIENT_SECRET = 'secret'
  process.env.REDIS_ENABLED = 'true'
  // Nothing listens on port 1: Redis is down.
  process.env.REDIS_URL = 'redis://127.0.0.1:1'
})

describe('Redis cache when Redis is unavailable', () => {
  it('treats lookups as cache misses instead of hanging', async () => {
    const { createCache } = await load()
    const cache = createCache()
    cache.connect()
    const result = await Promise.race([
      cache.getKey('some-url-hash'),
      new Promise((resolve) => {
        setTimeout(() => {
          resolve('timed out')
        }, 2000)
      }),
    ])
    expect(result).toBeNull()
    expect(() => {
      cache.setKey('some-url-hash', '{}')
    }).not.toThrow()
  })
})

describe('cacheResponses', () => {
  it('answers a repeated URL from the cache and never caches errors', async () => {
    const { cacheResponses, setObjCache } = await load()
    const store = new Map<string, string>()
    setObjCache({
      connect: () => undefined,
      getKey: (key) => Promise.resolve(store.get(key) ?? null),
      setKey: (key, data) => {
        store.set(key, data)
      },
      status: () => 'up',
      close: () => Promise.resolve(),
    })
    let calls = 0
    const app = express()
    app.get('/list', cacheResponses, (req, res) => {
      calls += 1
      if (req.query.fail === 'true') {
        res.status(400).json({ message: 'bad' })
        return
      }
      res.json({ calls, at: new Date(0) })
    })

    const first = await request(app).get('/list?a=1')
    const second = await request(app).get('/list?a=1')
    expect(first.body).toEqual({ calls: 1, at: '1970-01-01T00:00:00.000Z' })
    expect(second.status).toBe(200)
    expect(second.body).toEqual(first.body)
    expect(calls).toBe(1)

    // Another URL is another entry
    expect((await request(app).get('/list?a=2')).body.calls).toBe(2)

    await request(app).get('/list?fail=true')
    const retried = await request(app).get('/list?fail=true')
    expect(retried.status).toBe(400)
    expect(calls).toBe(4)
    expect(store.size).toBe(2)
  })
})

// The real Redis from dev/compose.yaml (--profile redis), if the root .env turns the cache on
// (CI does for the backend). Redis is optional, so without it only the outage tests above run.
const rootEnv = path.join(import.meta.dirname, '../../.env')
const rootSettings = fs.existsSync(rootEnv) ? parseEnv(fs.readFileSync(rootEnv, 'utf8')) : {}
const liveRedisUrl = rootSettings.REDIS_ENABLED === 'true' ? rootSettings.REDIS_URL : undefined

/** A TCP proxy to Redis that the test can cut and restore, to simulate an outage. */
function outageProxy(target: URL) {
  const sockets = new Set<net.Socket>()
  let server: net.Server | undefined
  const start = (port = 0) =>
    new Promise<number>((resolve) => {
      server = net.createServer((client) => {
        const upstream = net.connect(Number(target.port || 6379), target.hostname)
        for (const s of [client, upstream]) {
          sockets.add(s)
          s.on('close', () => sockets.delete(s))
          s.on('error', () => {
            // The test cuts these connections on purpose
          })
        }
        client.pipe(upstream).pipe(client)
      })
      const listening = server
      listening.listen(port, '127.0.0.1', () => {
        resolve((listening.address() as net.AddressInfo).port)
      })
    })
  const stop = () =>
    new Promise<void>((resolve) => {
      for (const s of sockets) s.destroy()
      if (server) {
        server.close(() => {
          resolve()
        })
      } else resolve()
    })
  return { start, stop }
}

async function eventually(fn: () => Promise<boolean>, timeoutMs: number): Promise<boolean> {
  const end = Date.now() + timeoutMs
  for (;;) {
    const value = await fn()
    if (value) return value
    if (Date.now() > end) return value
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

describe.skipIf(!liveRedisUrl)('Redis cache with a live Redis', () => {
  it('caches, survives an outage as cache misses, and resumes after reconnecting', async () => {
    const target = new URL(liveRedisUrl ?? '')
    const proxy = outageProxy(target)
    const port = await proxy.start()
    const viaProxy = new URL(liveRedisUrl ?? '')
    viaProxy.hostname = '127.0.0.1'
    viaProxy.port = String(port)
    process.env.REDIS_URL = viaProxy.toString()
    // Load config.ts afresh, so it reads the new REDIS_URL
    vi.resetModules()
    const { createCache } = await load()
    const cache = createCache()
    cache.connect()
    const key = `test:rediscache:${String(process.pid)}`
    try {
      const cached = await eventually(async () => {
        cache.setKey(key, 'value')
        return (await cache.getKey(key)) === 'value'
      }, 5000)
      expect(cached).toBe(true)

      await proxy.stop()
      const started = Date.now()
      expect(await cache.getKey(key)).toBeNull()
      expect(Date.now() - started).toBeLessThan(1000)

      await proxy.start(port)
      const resumed = await eventually(async () => (await cache.getKey(key)) === 'value', 15000)
      expect(resumed).toBe(true)
    } finally {
      await cache.close()
      await proxy.stop()
    }
  }, 30000)
})
