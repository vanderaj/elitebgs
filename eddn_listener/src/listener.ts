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

// Subscribes to the EDDN relay and hands each journal, market, outfitting and shipyard message
// to the journal. Every hour it also deletes the markets, outfitting and shipyards nobody has
// reported for 30 days.

import { Subscriber } from 'zeromq'

import { WorkQueue, type WorkQueueStats } from '@elitebgs/service'

import { reportError } from './bugsnag.ts'
import { config } from './config.ts'
import { decodeFrame } from './eddn/frame.ts'
import { logger } from './log.ts'
import { JOURNAL_SCHEMAS, Journal, MARKET_SCHEMA, OUTFITTING_SCHEMAS, SHIPYARD_SCHEMA } from './journal/index.ts'

/**
 * EDDN relays around 20 messages a second, so five silent minutes means the connection is
 * dead (or the relay is restarting, e.g. its weekly Thursday restart): start a fresh socket.
 */
export const SILENCE_LIMIT_MS = 5 * 60 * 1000

export interface ListenerStatus {
  connectedAt: number | null
  lastMessageAt: number | null
  messages: number
  reconnects: number
}

export const status: ListenerStatus = {
  connectedAt: null,
  lastMessageAt: null,
  messages: 0,
  reconnects: 0,
}

/** How often markets, outfitting and shipyards nobody has reported for 30 days are deleted */
const MARKET_DELETION_INTERVAL_MS = 60 * 60 * 1000

const journal = new Journal()
let socket: Subscriber | undefined
let watchdog: NodeJS.Timeout | undefined
let marketDeletion: NodeJS.Timeout | undefined
let deletingMarkets: Promise<void> | undefined

/**
 * Messages waiting for or being processed. Bounded: during a burst, or while the database is
 * slow, messages beyond the limit are dropped and counted rather than piling up in memory.
 */
const queue = new WorkQueue({
  concurrency: config.eddn.concurrency,
  limit: config.eddn.queueLimit,
  onError: (err) => {
    reportError(err)
  },
})

/** The queue's counts, for /health */
export function queueStats(): WorkQueueStats {
  return queue.stats
}

// A full queue drops messages until it has room: log the start and end of each spell, not
// every message.
let droppedBefore: number | null = null
function enqueue(task: () => Promise<unknown>): void {
  const accepted = queue.push(task)
  const { dropped } = queue.stats
  if (!accepted && droppedBefore === null) {
    droppedBefore = dropped - 1
    logger.warn(queue.stats, 'EDDN queue full: dropping messages until it has room')
  } else if (accepted && droppedBefore !== null) {
    logger.info({ ...queue.stats, droppedNow: dropped - droppedBefore }, 'EDDN queue has room again')
    droppedBefore = null
  }
}

function connectToEDDN(): void {
  const sock = new Subscriber()
  sock.connect(config.eddn.relay)
  sock.subscribe()
  socket = sock
  status.connectedAt = Date.now()
  logger.info(`Subscribed to the EDDN relay at ${config.eddn.relay}`)
  void receive(sock)
}

async function receive(sock: Subscriber): Promise<void> {
  try {
    for await (const [frame] of sock) {
      status.lastMessageAt = Date.now()
      status.messages++
      if (frame) handle(frame)
    }
  } catch (err) {
    // Closing the socket ends the loop; anything else is worth knowing about.
    if (!sock.closed) reportError(err)
  }
}

function handle(frame: Buffer): void {
  let envelope: unknown
  try {
    envelope = decodeFrame(frame)
  } catch (err) {
    reportError(err)
    return
  }
  if (
    typeof envelope !== 'object' ||
    envelope === null ||
    !('$schemaRef' in envelope) ||
    typeof envelope.$schemaRef !== 'string'
  ) {
    return
  }
  const { message, header } = envelope as { message?: unknown; header?: unknown }
  if (JOURNAL_SCHEMAS.includes(envelope.$schemaRef)) {
    enqueue(() => journal.trackSystem(message, header))
  } else if (envelope.$schemaRef === MARKET_SCHEMA) {
    enqueue(() => journal.trackMarket(message, header))
  } else if ((OUTFITTING_SCHEMAS as readonly string[]).includes(envelope.$schemaRef)) {
    enqueue(() => journal.trackOutfitting(message, header))
  } else if (envelope.$schemaRef === SHIPYARD_SCHEMA) {
    enqueue(() => journal.trackShipyard(message, header))
  }
}

/** Delete old markets, outfitting and shipyards, unless the last run is still going. */
function deleteOldMarkets(): void {
  if (deletingMarkets) return
  deletingMarkets = journal
    .deleteOldMarkets()
    .then(async (deleted) => {
      if (deleted > 0) logger.info({ deleted }, 'Deleted markets not reported for 30 days')
      const outfitting = await journal.deleteOldOutfitting()
      if (outfitting > 0)
        logger.info({ deleted: outfitting }, 'Deleted outfitting and shipyards not reported for 30 days')
    })
    .catch((err: unknown) => {
      reportError(err)
    })
    .finally(() => {
      deletingMarkets = undefined
    })
}

/** Connect to EDDN, and reconnect whenever it falls silent. */
export function start(): void {
  connectToEDDN()
  watchdog = setInterval(() => {
    const lastActivity = status.lastMessageAt ?? status.connectedAt ?? 0
    if (Date.now() - lastActivity > SILENCE_LIMIT_MS) {
      reportError(new Error('No message received from EDDN for more than 5 minutes, reconnecting'))
      socket?.close()
      status.reconnects++
      connectToEDDN()
    }
  }, 10000).unref()
  deleteOldMarkets()
  marketDeletion = setInterval(deleteOldMarkets, MARKET_DELETION_INTERVAL_MS).unref()
}

/** Unsubscribe from EDDN, then wait for the messages already queued to be processed. */
export async function stop(): Promise<void> {
  clearInterval(watchdog)
  clearInterval(marketDeletion)
  socket?.close()
  await queue.drained()
  await deletingMarkets
}
