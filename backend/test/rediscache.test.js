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
      new Promise((resolve) => setTimeout(() => resolve('timed out'), 2000))
    ])
    expect(result).toBeNull()
    expect(() => cache.setKey('some-url-hash', '{}')).not.toThrow()
  })
})
