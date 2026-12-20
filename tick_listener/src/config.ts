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
    // The HTTP port only serves /health: keep it on localhost unless a monitor elsewhere needs it
    HOST: z.string().min(1).default('127.0.0.1'),
    PORT: z.string().min(1).default('3014'),

    // tick.edcd.io is the only tick source: socket.io for live ticks, /api/ticks for history
    TICK_URL: z.url({ protocol: /^https?$/ }).default('https://tick.edcd.io'),

    MONGO_URL: z.string().min(1),
    MONGO_USER: z.string().optional(),
    MONGO_PASSWORD: z.string().optional(),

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
  console.error(formatConfigError('tick_listener', parsed.error))
  process.exit(1)
}
const env = parsed.data

export const config = Object.freeze({
  http: { host: env.HOST, port: env.PORT },
  tick: { url: env.TICK_URL.replace(/\/+$/, '') },
  mongo: { url: env.MONGO_URL, user: env.MONGO_USER, password: env.MONGO_PASSWORD },
  bugsnag: { enabled: env.BUGSNAG_ENABLED, apiKey: env.BUGSNAG_API_KEY },
})
