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

const { io } = require('socket.io-client')

const config = require('./config')
const bugsnagCaller = require('./bugsnag').bugsnagCaller
const tickTimesModel = require('./models/tick_times_v5')

// Elite Dangerous launched on 2014-12-16: an earlier "tick" is bad data.
const EARLIEST_TICK_MS = Date.parse('2014-12-16T00:00:00Z')
// Allow for clock skew between tick.edcd.io and us, but not ticks from the future.
const FUTURE_TOLERANCE_MS = 60 * 60 * 1000
const API_TIMEOUT_MS = 30 * 1000

const status = {
  connected: false,
  connectedAt: null,
  lastTickAt: null,
  ticksSaved: 0,
  reconnects: 0,
}

/**
 * Turn a tick value from tick.edcd.io (an ISO 8601 string) into a Date, or null when it
 * isn't a plausible tick time. The value comes from the network, so it is untrusted.
 *
 * @param {unknown} value
 * @param {number} [now]
 * @returns {Date | null}
 */
function parseTick(value, now = Date.now()) {
  if (typeof value !== 'string' || value.length > 40) return null
  const ms = Date.parse(value)
  if (Number.isNaN(ms) || ms < EARLIEST_TICK_MS || ms > now + FUTURE_TOLERANCE_MS) return null
  return new Date(ms)
}

/**
 * Store ticks that aren't stored yet. Idempotent: a tick already present is left alone.
 *
 * @param {Date[]} times
 * @returns {Promise<number>} how many ticks were new
 */
async function saveTicks(times) {
  if (times.length === 0) return 0
  const now = new Date()
  const result = await tickTimesModel.bulkWrite(
    times.map((time) => ({
      updateOne: {
        filter: { time },
        update: { $setOnInsert: { time, updated_at: now } },
        upsert: true,
      },
    })),
    { ordered: false },
  )
  status.ticksSaved += result.upsertedCount
  return result.upsertedCount
}

/**
 * Fetch tick.edcd.io's full tick history and store any ticks missed while we were
 * disconnected. On an empty database this loads every tick since 2018.
 *
 * @returns {Promise<number>} how many ticks were new
 */
async function backfill() {
  const response = await fetch(`${config.tick.url}/api/ticks`, { signal: AbortSignal.timeout(API_TIMEOUT_MS) })
  if (!response.ok) throw new Error(`Tick history request failed with HTTP ${response.status}`)
  const body = await response.json()
  if (!Array.isArray(body)) throw new Error('Tick history is not an array')
  const now = Date.now()
  const times = body.map((entry) => parseTick(entry?.TIME, now)).filter(Boolean)
  return saveTicks(times)
}

async function onTick(data) {
  const time = parseTick(data)
  if (!time) {
    console.log('Ignored an invalid tick value from the tick server')
    return
  }
  status.lastTickAt = time
  if (await saveTicks([time])) console.log(`New tick: ${time.toISOString()}`)
}

function report(err) {
  bugsnagCaller(err, {}, true)
}

/**
 * Connect to tick.edcd.io. socket.io reconnects by itself; after every (re)connection we
 * also backfill from the REST API, so ticks announced while we were away aren't lost.
 *
 * @returns {import('socket.io-client').Socket}
 */
function start() {
  const socket = io(config.tick.url, { transports: ['websocket', 'polling'] })

  socket.on('connect', () => {
    if (status.connectedAt) status.reconnects++
    status.connected = true
    status.connectedAt = Date.now()
    console.log(`Connected to the tick server at ${config.tick.url}`)
    backfill().then((added) => {
      if (added) console.log(`Backfilled ${added} ticks`)
    }, report)
  })

  socket.on('disconnect', (reason) => {
    status.connected = false
    console.log(`Disconnected from the tick server: ${reason}`)
  })

  socket.on('connect_error', (err) => {
    console.log(`Tick server connection error: ${err.message}`)
  })

  // tick.edcd.io sends the latest tick on connect and each new tick as 'message' (and also
  // as 'tick'); saving is idempotent, so handling one of them is enough.
  socket.on('message', (data) => {
    onTick(data).catch(report)
  })

  return socket
}

module.exports = { start, status, parseTick, saveTicks, backfill }
