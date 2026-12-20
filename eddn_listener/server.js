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

const express = require('express')
const logger = require('morgan')
const config = require('./config')

const bugsnagClient = require('./bugsnag').bugsnagClient

const listener = require('./listener')
const { rejections } = require('./schemas/journalv5')

const app = express()
const production = app.get('env') === 'production'

const bugsnagExpress = config.bugsnag.enabled ? bugsnagClient.getPlugin('express') : null

// Middleware runs in order: Bugsnag and the request log must come before the routes
if (bugsnagExpress) app.use(bugsnagExpress.requestHandler)
app.use(logger(production ? 'combined' : 'dev'))

// For systemd/monitoring: healthy while EDDN messages keep arriving.
app.get('/health', (req, res) => {
  const { status, SILENCE_LIMIT_MS } = listener
  const lastActivity = status.lastMessageAt ?? status.connectedAt
  const healthy = Date.now() - lastActivity <= SILENCE_LIMIT_MS
  res.status(healthy ? 200 : 503).json({
    healthy,
    lastMessageAt: status.lastMessageAt && new Date(status.lastMessageAt).toISOString(),
    messages: status.messages,
    reconnects: status.reconnects,
    // Messages ignored on purpose since startup, by reason (old software, fleet carriers...)
    rejections,
  })
})

require('./db')

if (bugsnagExpress) app.use(bugsnagExpress.errorHandler)

// Error handler: stack traces only outside production
// eslint-disable-next-line no-unused-vars
app.use(function (err, req, res, next) {
  if (!production) console.log(err)
  res.status(err.status || 500).send({ message: err.message, error: production ? {} : err })
})

module.exports = app
