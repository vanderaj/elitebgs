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

// Entry point: check the database, serve /new-member and /health, then log in to Discord.
// On SIGTERM it stops taking calls and events, lets those in progress finish, and logs out.

import { closeHttp, Lifecycle, listenHttp } from '@elitebgs/service'

import { reporter } from './bugsnag.ts'
import { client, stopClient } from './client.ts'
import { config } from './config.ts'
import { checkDatabase, closeDb } from './db.ts'
import { logger } from './log.ts'
import { app } from './server.ts'

const lifecycle = new Lifecycle({ logger, reportError: (err) => reporter.reportError(err) })

await lifecycle.start(async () => {
  lifecycle.onShutdown('database', closeDb)
  await checkDatabase()
  lifecycle.onShutdown('discord', stopClient)
  const server = await listenHttp(app, { ...config.http, logger })
  lifecycle.onShutdown('http', () => closeHttp(server))
  await client.login(config.discord.botToken)
})
