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

const redis = require('redis')

const config = require('../../config')
const redis_use = config.redis.enabled
const redis_timeout = config.redis.ttl

// singleton
let redisClient
let objCache

class CacheNone {
  constructor() {
    redisClient = null
  }

  connect() {
    console.log('Redis is not enabled, skipping.')
    return null
  }

  getKey() {
    return null
  }

  setKey() {
    return false
  }
}

class CacheRedis {
  constructor() {
    this.redisReady = false
    redisClient = null
  }

  connect() {
    if (redis_use && redisClient === null) {
      const redisUrl = new URL(config.redis.url)
      console.log(`Attempting to connect to Redis at ${redisUrl.host}`)
      redisClient = redis.createClient(config.redis.url)

      redisClient.on('connected', () => {
        console.log('Connected to Redis')
        this.redisReady = true
      })

      redisClient.on('ready', () => {
        console.log('Redis is ready')
        this.redisReady = true
      })

      //log error to the console if any occurs
      redisClient.on('error', (err) => {
        this.redisReady = false
        console.log('Redis error: disabling Redis')
        redisClient.quit()
        redisClient = null
        objCache = new CacheNone()
        console.log(err)
      })
    }
    return redisClient
  }

  getKey(key) {
    return new Promise((resolve, reject) => {
      if (redis_use && redisClient !== null && this.redisReady) {
        redisClient.get(key, (err, data) => {
          if (err) return reject(err)
          return resolve(data)
        })
      } else {
        // Redis is unavailable: behave as a cache miss. (This used to return without
        // resolving, so every cached API request hung forever once Redis went away.)
        return resolve(null)
      }
    })
  }

  setKey(urlHash, data) {
    if (redis_use && redisClient !== null && this.redisReady) {
      redisClient.setex(urlHash, redis_timeout, data)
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
  objCache,
  redisClient,
  setObjCache
}
