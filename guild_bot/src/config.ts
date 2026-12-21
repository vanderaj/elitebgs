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
  service: 'guild_bot',
  dir: path.join(import.meta.dirname, '..'),
  schema: z
    .object({
      // Only the backend calls this service: keep it on localhost unless they run on different hosts
      ...httpEnv('3015'),
      // Shared with the backend, which sends it as a bearer token on POST /new-member
      GUILD_BOT_SECRET: z.string().min(32, 'must be at least 32 characters (openssl rand -hex 32)'),
      ...postgresEnv,
      DISCORD_BOT_TOKEN: z.string().min(1),
      ...bugsnagEnv,
      ...logEnv,
    })
    .superRefine((values, ctx) => {
      requireWhen(values, ctx, 'BUGSNAG_ENABLED', 'BUGSNAG_API_KEY')
    }),
})

export const config = Object.freeze({
  http: { host: env.HOST, port: env.PORT, secret: env.GUILD_BOT_SECRET },
  database: databaseSettings(env, 'elitebgs-guild-bot'),
  discord: { botToken: env.DISCORD_BOT_TOKEN },
  bugsnag: { enabled: env.BUGSNAG_ENABLED, apiKey: env.BUGSNAG_API_KEY },
  log: { level: env.LOG_LEVEL },
})
