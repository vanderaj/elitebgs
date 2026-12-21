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

import { io, type Socket } from 'socket.io-client'

import { InFlight } from '@elitebgs/service'

import { reportError } from './bugsnag.ts'
import { config } from './config.ts'
import { logger } from './log.ts'
import { saveTicks } from './data/ticks.ts'

// Elite Dangerous launched on 2014-12-16: an earlier "tick" is bad data.
const EARLIEST_TICK_MS = Date.parse('2014-12-16T00:00:00Z')
// Allow for clock skew between tick.edcd.io and us, but not ticks from the future.
const FUTURE_TOLERANCE_MS = 60 * 60 * 1000
const API_TIMEOUT_MS = 30 * 1000

export interface ListenerStatus {
  connected: boolean
  /** When the current (or last) connection was made, in ms since 1970 */
  connectedAt: number | null
  lastTickAt: Date | null
  ticksSaved: number
  reconnects: number
}

export const status: ListenerStatus = {
  connected: false,
  connectedAt: null,
  lastTickAt: null,
  ticksSaved: 0,
  reconnects: 0,
}

/**
 * Turn a tick value from tick.edcd.io (an ISO 8601 string) into a Date, or null when it
 * isn't a plausible tick time. The value comes from the network, so it is untrusted.
 */
export function parseTick(value: unknown, now = Date.now()): Date | null {
  if (typeof value !== 'string' || value.length > 40) return null
  const ms = Date.parse(value)
  if (Number.isNaN(ms) || ms < EARLIEST_TICK_MS || ms > now + FUTURE_TOLERANCE_MS) return null
  return new Date(ms)
}

/** Store ticks that aren't stored yet, counting them in the status. Returns how many were new. */
async function storeTicks(times: readonly Date[]): Promise<number> {
  const added = await saveTicks(times)
  status.ticksSaved += added
  return added
}

/**
 * Fetch tick.edcd.io's full tick history and store any ticks missed while we were
 * disconnected. On an empty database this loads every tick since 2018. Returns how many
 * ticks were new.
 */
export async function backfill(): Promise<number> {
  const response = await fetch(`${config.tick.url}/api/ticks`, { signal: AbortSignal.timeout(API_TIMEOUT_MS) })
  if (!response.ok) throw new Error(`Tick history request failed with HTTP ${String(response.status)}`)
  const body: unknown = await response.json()
  if (!Array.isArray(body)) throw new Error('Tick history is not an array')
  const now = Date.now()
  const times = body.flatMap((entry: unknown) => {
    const value = typeof entry === 'object' && entry !== null && 'TIME' in entry ? entry.TIME : undefined
    const time = parseTick(value, now)
    return time ? [time] : []
  })
  return storeTicks(times)
}

/** Saves in progress, so a shutdown can let them finish. */
const saving = new InFlight()

async function onTick(data: unknown): Promise<void> {
  const time = parseTick(data)
  if (!time) {
    logger.warn({ value: String(data).slice(0, 100) }, 'Ignored an invalid tick value from the tick server')
    return
  }
  status.lastTickAt = time
  if (await storeTicks([time])) logger.info({ tick: time.toISOString() }, 'New tick')
}

/**
 * Connect to tick.edcd.io. socket.io reconnects by itself; after every (re)connection we
 * also backfill from the REST API, so ticks announced while we were away aren't lost.
 */
export function start(): Socket {
  const socket = io(config.tick.url, { transports: ['websocket', 'polling'] })

  socket.on('connect', () => {
    if (status.connectedAt) status.reconnects++
    status.connected = true
    status.connectedAt = Date.now()
    logger.info(`Connected to the tick server at ${config.tick.url}`)
    saving.run(backfill()).then((added) => {
      if (added) logger.info({ added }, `Backfilled ${String(added)} ticks`)
    }, reportError)
  })

  socket.on('disconnect', (reason) => {
    status.connected = false
    logger.warn({ reason }, 'Disconnected from the tick server')
  })

  socket.on('connect_error', (err) => {
    logger.warn({ err }, `Tick server connection error: ${err.message}`)
  })

  // tick.edcd.io sends the latest tick on connect and each new tick as 'message' (and also
  // as 'tick'); saving is idempotent, so handling one of them is enough.
  socket.on('message', (data: unknown) => {
    saving.run(onTick(data)).catch(reportError)
  })

  return socket
}

/** Disconnect from tick.edcd.io, then wait for the ticks already received to be saved. */
export async function stop(socket: Socket): Promise<void> {
  socket.removeAllListeners()
  socket.disconnect()
  status.connected = false
  await saving.drained()
}
