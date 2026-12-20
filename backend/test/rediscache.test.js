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

import { describe, it, expect, beforeAll } from 'vitest'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { parseEnv } from 'node:util'

const require = createRequire(import.meta.url)

beforeAll(() => {
  process.env.ELITEBGS_SKIP_DOTENV = 'true'
  process.env.MONGO_URL = 'mongodb://127.0.0.1:1/unused'
  process.env.SESSION_SECRET = 'x'.repeat(32)
  process.env.DISCORD_CLIENT_ID = 'id'
  process.env.DISCORD_CLIENT_SECRET = 'secret'
  process.env.REDIS_ENABLED = 'true'
  // Nothing listens on port 1: Redis is down.
  process.env.REDIS_URL = 'redis://127.0.0.1:1'
})

describe('Redis cache when Redis is unavailable', () => {
  it('treats lookups as cache misses instead of hanging', async () => {
    const redisCache = require('../modules/utilities/rediscache')
    const cache = new redisCache.CacheFactory()
    cache.connect()
    const result = await Promise.race([
      cache.getKey('some-url-hash'),
      new Promise((resolve) => setTimeout(() => resolve('timed out'), 2000)),
    ])
    expect(result).toBeNull()
    expect(() => cache.setKey('some-url-hash', '{}')).not.toThrow()
  })
})

// The real Redis from dev/compose.yaml, if the root .env configures one (it does locally and in CI).
const rootEnv = path.join(import.meta.dirname, '../../.env')
const liveRedisUrl = fs.existsSync(rootEnv) ? parseEnv(fs.readFileSync(rootEnv, 'utf8')).REDIS_URL : undefined

/** A TCP proxy to Redis that the test can cut and restore, to simulate an outage. */
function outageProxy(target) {
  const sockets = new Set()
  let server
  const start = (port = 0) =>
    new Promise((resolve) => {
      server = net.createServer((client) => {
        const upstream = net.connect(Number(target.port || 6379), target.hostname)
        for (const s of [client, upstream]) {
          sockets.add(s)
          s.on('close', () => sockets.delete(s))
          s.on('error', () => {})
        }
        client.pipe(upstream).pipe(client)
      })
      server.listen(port, '127.0.0.1', () => resolve(server.address().port))
    })
  const stop = () =>
    new Promise((resolve) => {
      for (const s of sockets) s.destroy()
      server.close(resolve)
    })
  return { start, stop }
}

async function eventually(fn, timeoutMs) {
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
    const target = new URL(liveRedisUrl)
    const proxy = outageProxy(target)
    const port = await proxy.start()
    const viaProxy = new URL(liveRedisUrl)
    viaProxy.hostname = '127.0.0.1'
    viaProxy.port = String(port)
    process.env.REDIS_URL = viaProxy.toString()
    for (const mod of ['../config', '../modules/utilities/rediscache']) delete require.cache[require.resolve(mod)]
    const redisCache = require('../modules/utilities/rediscache')
    const cache = new redisCache.CacheFactory()
    cache.connect()
    const key = `test:rediscache:${process.pid}`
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
