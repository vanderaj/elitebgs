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

const zlib = require('node:zlib')
const zmq = require('zeromq')

const schemas = require('./schemas')
const bugsnagCaller = require('./bugsnag').bugsnagCaller

const EDDN_RELAY = 'tcp://eddn.edcd.io:9500'
// EDDN relays around 20 messages a second, so five silent minutes means the connection is
// dead (or the relay is restarting, e.g. its weekly Thursday restart): start a fresh socket.
const SILENCE_LIMIT_MS = 5 * 60 * 1000

const status = {
  connectedAt: null,
  lastMessageAt: null,
  messages: 0,
  reconnects: 0,
}

let sock

function connectToEDDN() {
  sock = new zmq.Subscriber()
  sock.connect(EDDN_RELAY)
  sock.subscribe()
  status.connectedAt = Date.now()
  console.log(`Subscribed to the EDDN relay at ${EDDN_RELAY}`)
  receive(sock)
}

async function receive(socket) {
  try {
    for await (const [frame] of socket) {
      status.lastMessageAt = Date.now()
      status.messages++
      handle(frame)
    }
  } catch (err) {
    // Closing the socket ends the loop; anything else is worth knowing about.
    if (!socket.closed) {
      bugsnagCaller(err)
    }
  }
}

function handle(frame) {
  let message
  try {
    message = JSON.parse(zlib.inflateSync(frame))
  } catch (err) {
    bugsnagCaller(err)
    return
  }
  const journalV5 = new schemas.journalV5()
  if (journalV5.schemaId.includes(message.$schemaRef)) {
    // Not awaited: messages are processed concurrently, as they always have been.
    journalV5.trackSystem(message.message, message.header).catch((err) => bugsnagCaller(err))
  }
}

connectToEDDN()

setInterval(() => {
  const lastActivity = status.lastMessageAt ?? status.connectedAt
  if (Date.now() - lastActivity > SILENCE_LIMIT_MS) {
    bugsnagCaller(new Error('No message received from EDDN for more than 5 minutes, reconnecting'))
    sock.close()
    status.reconnects++
    connectToEDDN()
  }
}, 10000).unref()

module.exports = { status, SILENCE_LIMIT_MS }
