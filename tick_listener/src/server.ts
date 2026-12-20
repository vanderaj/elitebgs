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

import express, { type ErrorRequestHandler } from 'express'
import logger from 'morgan'

import { bugsnagClient } from './bugsnag.ts'
import { status } from './listener.ts'

export const app = express()
const production = app.get('env') === 'production'

const bugsnagExpress = bugsnagClient?.getPlugin('express')

// Middleware runs in order: Bugsnag and the request log must come before the routes
if (bugsnagExpress) app.use(bugsnagExpress.requestHandler)
app.use(logger(production ? 'combined' : 'dev'))

// For systemd/monitoring: healthy while connected to the tick server.
// (Ticks themselves are irregular, so their age says little about our health.)
app.get('/health', (_req, res) => {
  res.status(status.connected ? 200 : 503).json({
    healthy: status.connected,
    connectedAt: status.connectedAt && new Date(status.connectedAt).toISOString(),
    lastTickAt: status.lastTickAt?.toISOString() ?? null,
    ticksSaved: status.ticksSaved,
    reconnects: status.reconnects,
  })
})

if (bugsnagExpress) app.use(bugsnagExpress.errorHandler)

// Error handler: stack traces only outside production
const errorHandler: ErrorRequestHandler = (err: { status?: number; message?: string }, _req, res, _next) => {
  if (!production) console.log(err)
  res.status(err.status ?? 500).send({ message: err.message, error: production ? {} : err })
}
app.use(errorHandler)
