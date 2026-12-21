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

// Entry point: check the database, connect the cache, and serve the API and the website's
// backend. On SIGTERM it stops taking requests, finishes those in progress, and closes the
// cache and the database.

import { closeHttp, Lifecycle, listenHttp } from '@elitebgs/service'

import { reporter } from './bugsnag.ts'
import { config } from './config.ts'
import { checkDatabase, closeDb } from './db.ts'
import { logger } from './log.ts'
import { app, cache } from './server.ts'

const lifecycle = new Lifecycle({ logger, reportError: (err) => reporter.reportError(err) })

await lifecycle.start(async () => {
  lifecycle.onShutdown('database', closeDb)
  await checkDatabase()
  cache.connect()
  lifecycle.onShutdown('cache', () => cache.close())
  const server = await listenHttp(app, { ...config.http, logger })
  logger.info(`Environment: ${String(app.get('env'))}`)
  lifecycle.onShutdown('http', () => closeHttp(server))
})
