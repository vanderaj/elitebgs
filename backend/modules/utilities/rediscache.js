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

'use strict'

const { createClient } = require('@redis/client')

const config = require('../../config')
const redis_use = config.redis.enabled
const redis_timeout = config.redis.ttl

// Reconnect after 0.5 s, doubling up to 30 s, for as long as it takes.
const reconnectStrategy = (retries) => Math.min(500 * 2 ** retries, 30000)

// singleton
let redisClient = null

class CacheNone {
  constructor() {
    redisClient = null
  }

  connect() {
    console.log('Redis is not enabled, skipping.')
    return null
  }

  getKey() {
    return Promise.resolve(null)
  }

  setKey() {
    return false
  }

  /** For /health */
  status() {
    return 'disabled'
  }
}

/**
 * A cache in front of the API routes. Redis being down is never an error for callers:
 * lookups are cache misses and stores are skipped until the client has reconnected.
 */
class CacheRedis {
  constructor() {
    redisClient = null
    this.down = false
  }

  connect() {
    if (redis_use && redisClient === null) {
      const redisUrl = new URL(config.redis.url)
      console.log(`Attempting to connect to Redis at ${redisUrl.host}`)
      redisClient = createClient({
        url: config.redis.url,
        socket: { connectTimeout: 5000, reconnectStrategy },
        // Fail commands at once while disconnected instead of queueing them
        disableOfflineQueue: true,
      })
      redisClient.on('ready', () => {
        this.down = false
        console.log('Redis is ready')
      })
      // The client keeps retrying; log the outage once, not on every attempt.
      redisClient.on('error', (err) => {
        if (!this.down) {
          this.down = true
          console.log(`Redis unavailable, caching paused until it reconnects: ${err.message}`)
        }
      })
      redisClient.connect().catch(() => {
        // Reported by the 'error' handler; reconnectStrategy keeps trying.
      })
    }
    return redisClient
  }

  async getKey(key) {
    if (!redis_use || redisClient === null || !redisClient.isReady) {
      return null
    }
    try {
      return await redisClient.get(key)
    } catch {
      return null
    }
  }

  setKey(urlHash, data) {
    if (redis_use && redisClient !== null && redisClient.isReady) {
      redisClient.set(urlHash, data, { EX: redis_timeout }).catch(() => {})
    }
  }

  /** For /health: the cache being down slows the API, it doesn't break it */
  status() {
    return redisClient !== null && redisClient.isReady ? 'up' : 'down'
  }

  /** Close the connection (tests and shutdown). */
  async close() {
    if (redisClient !== null) {
      const client = redisClient
      redisClient = null
      client.destroy()
    }
  }
}

// In memory object cache
class CacheFactory {
  constructor() {
    if (redis_use) {
      return new CacheRedis()
    }
    return new CacheNone()
  }
}

function setObjCache(objCache) {
  this.objCache = objCache
}

module.exports = {
  CacheFactory,
  // The cache the routes use, set once at startup by setObjCache()
  objCache: null,
  setObjCache,
}
