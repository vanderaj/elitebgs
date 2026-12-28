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

// Entry point for the HTTP server (systemd runs this): serve /mcp and /health. On SIGTERM it
// stops taking requests, lets those in hand finish, and closes.

import { closeHttp, Lifecycle, listenHttp } from '@elitebgs/service'

import { createApp } from './app.ts'
import { bugsnagClient, reporter } from './bugsnag.ts'
import { config } from './config.ts'
import { logger } from './log.ts'
import { serverFactory } from './mcp.ts'

const lifecycle = new Lifecycle({ logger, reportError: (err) => reporter.reportError(err) })

async function checkApi(): Promise<boolean> {
  const response = await fetch(`${config.api.url}/api/ebgs/v6/ticks`, { signal: AbortSignal.timeout(5000) })
  return response.ok
}

await lifecycle.start(async () => {
  const { app, inFlight, close } = createApp({
    createServer: serverFactory({ apiUrl: config.api.url, logger }),
    logger,
    publicHost: config.publicHost,
    trustProxy: config.trustProxy,
    rateLimit: config.rateLimit,
    concurrency: config.concurrency,
    checkApi,
    bugsnag: bugsnagClient?.getPlugin('express'),
  })
  const server = await listenHttp(app, { ...config.http, logger })
  lifecycle.onShutdown('mcp handler', close)
  lifecycle.onShutdown('requests in hand', () => inFlight.drained())
  lifecycle.onShutdown('http', () => closeHttp(server))
})
