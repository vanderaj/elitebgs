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

// Server-side configuration for the frontend's Express server and build.
// Nothing here is sent to the browser. Browser values must be VUE_APP_* variables,
// which are public by definition: never put a secret in one.

const { z } = require('zod')
const { loadEnv, formatConfigError } = require('../shared/load-env')

loadEnv(__dirname)

const bool = z.enum(['true', 'false']).transform((v) => v === 'true')

const schema = z
  .object({
    BUGSNAG_ENABLED: bool.prefault('false'),
    BUGSNAG_API_KEY: z.string().optional(),
    // Same meaning as the backend's (see .env.example)
    TRUST_PROXY: z
      .string()
      .min(1)
      .default('loopback')
      .transform((v) => (v === 'true' ? true : v === 'false' ? false : /^\d+$/.test(v) ? Number(v) : v)),
    // Page loads (not assets) per client IP per minute
    PAGE_RATE_LIMIT: z.coerce.number().int().positive().default(120)
  })
  .superRefine((env, ctx) => {
    if (env.BUGSNAG_ENABLED && !env.BUGSNAG_API_KEY) {
      ctx.addIssue({ code: 'custom', path: ['BUGSNAG_API_KEY'], message: 'required when BUGSNAG_ENABLED=true' })
    }
  })

const parsed = schema.safeParse(process.env)
if (!parsed.success) {
  console.error(formatConfigError('frontend', parsed.error))
  process.exit(1)
}
const env = parsed.data

module.exports = Object.freeze({
  trustProxy: env.TRUST_PROXY,
  pageRateLimit: env.PAGE_RATE_LIMIT,
  bugsnag: {
    enabled: env.BUGSNAG_ENABLED,
    apiKey: env.BUGSNAG_API_KEY
  }
})
