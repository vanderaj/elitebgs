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

// Settings from the environment, read once and checked here (CLAUDE.md: nothing else reads process.env).

import path from 'node:path'

import { z } from 'zod'

import { databaseSettings, postgresEnv } from '@elitebgs/db'
import { bugsnagEnv, httpEnv, loadConfig, logEnv, requireWhen } from '@elitebgs/service'

const env = loadConfig({
  service: 'tick_listener',
  dir: path.join(import.meta.dirname, '..'),
  schema: z
    .object({
      // The HTTP port only serves /health: keep it on localhost unless a monitor elsewhere needs it
      ...httpEnv('3014'),
      // tick.edcd.io is the only tick source: socket.io for live ticks, /api/ticks for history
      TICK_URL: z.url({ protocol: /^https?$/ }).default('https://tick.edcd.io'),
      ...postgresEnv,
      ...bugsnagEnv,
      ...logEnv,
    })
    .superRefine((values, ctx) => {
      requireWhen(values, ctx, 'BUGSNAG_ENABLED', 'BUGSNAG_API_KEY')
    }),
})

export const config = Object.freeze({
  http: { host: env.HOST, port: env.PORT },
  tick: { url: env.TICK_URL.replace(/\/+$/, '') },
  database: databaseSettings(env, 'elitebgs-tick-listener'),
  bugsnag: { enabled: env.BUGSNAG_ENABLED, apiKey: env.BUGSNAG_API_KEY },
  log: { level: env.LOG_LEVEL },
})
