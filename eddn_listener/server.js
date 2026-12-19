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
    rejections
  })
})

require('./db')

let bugsnagClientMiddleware = {}

if (config.bugsnag.enabled) {
  bugsnagClientMiddleware = bugsnagClient.getPlugin('express')
  app.use(bugsnagClientMiddleware.requestHandler)
}

// error handlers
if (config.bugsnag.enabled) {
  app.use(bugsnagClientMiddleware.errorHandler)
}

// development error handler
// will print stacktrace
if (app.get('env') === 'development') {
  app.use(logger('dev'))
  // eslint-disable-next-line no-unused-vars
  app.use(function (err, req, res, next) {
    res.status(err.status || 500)
    res.send({
      message: err.message,
      error: err
    })
    console.log(err)
  })
}

// production error handler
// no stacktraces leaked to user
if (app.get('env') === 'production') {
  app.use(logger('combined'))
  // eslint-disable-next-line no-unused-vars
  app.use(function (err, req, res, next) {
    res.status(err.status || 500)
    res.send({
      message: err.message,
      error: {}
    })
  })
}

module.exports = app
