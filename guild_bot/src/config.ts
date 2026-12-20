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

import path from 'node:path'

import { z } from 'zod'

import { formatConfigError, loadEnv } from '../../shared/load-env.js'

loadEnv(path.join(import.meta.dirname, '..'))

const bool = z.enum(['true', 'false']).transform((v) => v === 'true')

const schema = z
  .object({
    // Only the backend calls this service: keep it on localhost unless they run on different hosts
    HOST: z.string().min(1).default('127.0.0.1'),
    PORT: z.string().min(1).default('3015'),
    // Shared with the backend, which sends it as a bearer token on POST /new-member
    GUILD_BOT_SECRET: z.string().min(32, 'must be at least 32 characters (openssl rand -hex 32)'),

    MONGO_URL: z.string().min(1),
    MONGO_USER: z.string().optional(),
    MONGO_PASSWORD: z.string().optional(),

    DISCORD_BOT_TOKEN: z.string().min(1),

    BUGSNAG_ENABLED: bool.prefault('false'),
    BUGSNAG_API_KEY: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.BUGSNAG_ENABLED && !env.BUGSNAG_API_KEY) {
      ctx.addIssue({ code: 'custom', path: ['BUGSNAG_API_KEY'], message: 'required when BUGSNAG_ENABLED=true' })
    }
  })

const parsed = schema.safeParse(process.env)
if (!parsed.success) {
  console.error(formatConfigError('guild_bot', parsed.error))
  process.exit(1)
}
const env = parsed.data

export const config = Object.freeze({
  http: { host: env.HOST, port: env.PORT, secret: env.GUILD_BOT_SECRET },
  mongo: { url: env.MONGO_URL, user: env.MONGO_USER, password: env.MONGO_PASSWORD },
  discord: { botToken: env.DISCORD_BOT_TOKEN },
  bugsnag: { enabled: env.BUGSNAG_ENABLED, apiKey: env.BUGSNAG_API_KEY },
})
