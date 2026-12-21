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

import crypto from 'node:crypto'

import { createClient } from '@redis/client'
import type { RequestHandler } from 'express'

import { config } from '../../config.ts'
import { logger } from '../../log.ts'

/** A cache in front of the API routes. Being unavailable is never an error for callers. */
export interface Cache {
  connect(): void
  /** The cached value, or null on a miss (or while the cache is down) */
  getKey(key: string): Promise<string | null>
  setKey(key: string, data: string): void
  /** For /health */
  status(): 'disabled' | 'up' | 'down'
  /** Close the connection (tests and shutdown). */
  close(): Promise<void>
}

// Reconnect after 0.5 s, doubling up to 30 s, for as long as it takes.
const reconnectStrategy = (retries: number) => Math.min(500 * 2 ** retries, 30000)

function newClient(url: string) {
  return createClient({
    url,
    socket: { connectTimeout: 5000, reconnectStrategy },
    // Fail commands at once while disconnected instead of queueing them
    disableOfflineQueue: true,
  })
}

/** The cache when Redis is off: every lookup is a miss. */
class CacheNone implements Cache {
  connect(): void {
    logger.info('Redis is not enabled: no cache')
  }

  getKey(): Promise<null> {
    return Promise.resolve(null)
  }

  setKey(): void {
    // Nothing to store
  }

  status(): 'disabled' {
    return 'disabled'
  }

  close(): Promise<void> {
    return Promise.resolve()
  }
}

/**
 * Redis being down is never an error for callers: lookups are cache misses and stores are
 * skipped until the client has reconnected.
 */
class CacheRedis implements Cache {
  #client: ReturnType<typeof newClient> | null = null
  #down = false
  readonly #url: string

  constructor(url: string) {
    this.#url = url
  }

  connect(): void {
    if (this.#client !== null) return
    logger.info(`Connecting to Redis at ${new URL(this.#url).host}`)
    const client = newClient(this.#url)
    client.on('ready', () => {
      this.#down = false
      logger.info('Redis is ready')
    })
    // The client keeps retrying; log the outage once, not on every attempt.
    client.on('error', (err: Error) => {
      if (!this.#down) {
        this.#down = true
        logger.warn({ err }, `Redis unavailable, caching paused until it reconnects: ${err.message}`)
      }
    })
    client.connect().catch(() => {
      // Reported by the 'error' handler; reconnectStrategy keeps trying.
    })
    this.#client = client
  }

  async getKey(key: string): Promise<string | null> {
    if (!this.#client?.isReady) return null
    try {
      return await this.#client.get(key)
    } catch {
      return null
    }
  }

  setKey(key: string, data: string): void {
    if (this.#client?.isReady) {
      this.#client.set(key, data, { expiration: { type: 'EX', value: config.redis.ttl } }).catch(() => {
        // A failed store is only a missed cache entry
      })
    }
  }

  // The cache being down slows the API, it doesn't break it
  status(): 'up' | 'down' {
    return this.#client?.isReady ? 'up' : 'down'
  }

  close(): Promise<void> {
    const client = this.#client
    this.#client = null
    client?.destroy()
    return Promise.resolve()
  }
}

/** A Redis cache when REDIS_ENABLED is set, otherwise one that never hits. */
export function createCache(): Cache {
  return config.redis.enabled && config.redis.url ? new CacheRedis(config.redis.url) : new CacheNone()
}

let current: Cache = new CacheNone()

/** The cache the routes use, set once at startup by setObjCache(). */
export function objCache(): Cache {
  return current
}

export function setObjCache(cache: Cache): void {
  current = cache
}

/**
 * Serve a GET from the cache when it is there, and cache each 200 JSON response, keyed by a
 * SHA-256 of the URL. Errors are never cached, and a cache that is off or down only means a miss.
 */
export const cacheResponses: RequestHandler = async (req, res, next) => {
  const key = crypto.createHash('sha256').update(req.originalUrl).digest('hex')
  const cached = await objCache().getKey(key)
  if (cached !== null) {
    res.status(200).json(JSON.parse(cached))
    return
  }
  const send = res.json
  res.json = (body: unknown) => {
    if (res.statusCode === 200) objCache().setKey(key, JSON.stringify(body))
    return send.call(res, body)
  }
  next()
}
