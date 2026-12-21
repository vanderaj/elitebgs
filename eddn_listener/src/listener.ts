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

// Subscribes to the EDDN relay and hands each journal message to the journal.

import { inflateSync } from 'node:zlib'

import { Subscriber } from 'zeromq'

import { InFlight } from '@elitebgs/service'

import { reportError } from './bugsnag.ts'
import { config } from './config.ts'
import { logger } from './log.ts'
import { JOURNAL_SCHEMAS, Journal } from './journal.ts'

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

const journal = new Journal()
let socket: Subscriber | undefined
let watchdog: NodeJS.Timeout | undefined
/** Messages being processed, so a shutdown can let them finish. */
const processing = new InFlight()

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
    envelope = JSON.parse(inflateSync(frame).toString())
  } catch (err) {
    reportError(err)
    return
  }
  if (
    typeof envelope === 'object' &&
    envelope !== null &&
    '$schemaRef' in envelope &&
    typeof envelope.$schemaRef === 'string' &&
    JOURNAL_SCHEMAS.includes(envelope.$schemaRef)
  ) {
    const { message, header } = envelope as { message?: unknown; header?: unknown }
    // Not awaited: messages are processed concurrently, as they always have been.
    processing.run(journal.trackSystem(message, header)).catch((err: unknown) => {
      reportError(err)
    })
  }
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
}

/** Unsubscribe from EDDN, then wait for the messages already received to be processed. */
export async function stop(): Promise<void> {
  clearInterval(watchdog)
  socket?.close()
  await processing.drained()
}
