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

const { z } = require('zod')
const { loadEnv, formatConfigError } = require('../shared/load-env')

loadEnv(__dirname)

const bool = z.enum(['true', 'false']).transform((v) => v === 'true')

const schema = z
  .object({
    MONGO_URL: z.string().min(1),
    MONGO_USER: z.string().optional(),
    MONGO_PASSWORD: z.string().optional(),

    DISCORD_BOT_TOKEN: z.string().min(1),

    BUGSNAG_ENABLED: bool.prefault('false'),
    BUGSNAG_API_KEY: z.string().optional()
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

module.exports = Object.freeze({
  mongo: { url: env.MONGO_URL, user: env.MONGO_USER, password: env.MONGO_PASSWORD },
  discord: { botToken: env.DISCORD_BOT_TOKEN },
  bugsnag: { enabled: env.BUGSNAG_ENABLED, apiKey: env.BUGSNAG_API_KEY }
})
