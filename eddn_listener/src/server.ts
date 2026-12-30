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
import { accessLog } from '@elitebgs/service'

import { databaseIsUp } from '@elitebgs/db'

import { bugsnagClient } from './bugsnag.ts'
import { logger } from './log.ts'
import { pool } from './db.ts'
import { marketStatus, outfittingStatus, rejections } from './journal/index.ts'
import { queueStats, SILENCE_LIMIT_MS, status } from './listener.ts'

export const app = express()
const production = app.get('env') === 'production'

const bugsnagExpress = bugsnagClient?.getPlugin('express')

// Middleware runs in order: Bugsnag and the request log must come before the routes
if (bugsnagExpress) app.use(bugsnagExpress.requestHandler)
app.use(accessLog(logger))

// For systemd/monitoring: healthy while EDDN messages keep arriving and the database answers.
app.get('/health', async (_req, res) => {
  const lastActivity = status.lastMessageAt ?? status.connectedAt ?? 0
  const database = (await databaseIsUp(pool)) ? 'up' : 'down'
  const healthy = Date.now() - lastActivity <= SILENCE_LIMIT_MS && database === 'up'
  res.status(healthy ? 200 : 503).json({
    healthy,
    database,
    lastMessageAt: status.lastMessageAt && new Date(status.lastMessageAt).toISOString(),
    messages: status.messages,
    reconnects: status.reconnects,
    // Messages waiting or being processed, and totals since startup (dropped: the queue was full)
    queue: queueStats(),
    // Messages ignored on purpose since startup, by reason (old software, fleet carriers...)
    rejections,
    // Markets stored and deleted (not reported for 30 days) since startup
    markets: marketStatus,
    // Outfitting and shipyards stored, and both deleted, since startup
    outfitting: outfittingStatus,
  })
})

if (bugsnagExpress) app.use(bugsnagExpress.errorHandler)

// Error handler: stack traces only outside production
const errorHandler: ErrorRequestHandler = (err: { status?: number; message?: string }, _req, res, _next) => {
  // Client errors are in the access log; a server error is a fault, so log it in full
  if ((err.status ?? 500) >= 500) logger.error({ err }, err.message ?? 'request failed')
  res.status(err.status ?? 500).send({ message: err.message, error: production ? {} : err })
}
app.use(errorHandler)
