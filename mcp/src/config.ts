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

import { bugsnagEnv, httpEnv, loadConfig, logEnv, requireWhen } from '@elitebgs/service'

const production = process.env.NODE_ENV === 'production'

const httpUrl = z.url({ protocol: /^https?$/ })

const env = loadConfig({
  service: 'mcp',
  dir: path.join(import.meta.dirname, '..'),
  schema: z
    .object({
      ...httpEnv('3016'),
      // The backend whose public API the tools read: the address it listens on (the MCP server
      // adds /api). Every tool goes through it, so the MCP server reaches nothing the API doesn't.
      MCP_API_URL: production ? httpUrl : httpUrl.default('http://localhost:3011'),
      // The site's public address: its host name is the one, besides localhost, that requests may
      // name in Host and Origin (DNS rebinding protection)
      PUBLIC_URL: production ? z.url({ protocol: /^https$/ }) : httpUrl.default('http://localhost:3010'),
      // Express 'trust proxy': which peers may set X-Forwarded-For (the client IP for rate limits)
      TRUST_PROXY: z
        .string()
        .min(1)
        .default('loopback')
        .transform((v) => (v === 'true' ? true : v === 'false' ? false : /^\d+$/.test(v) ? Number(v) : v)),
      // MCP requests per client IP per minute (the API's own limit applies to each client as well)
      MCP_RATE_LIMIT: z.coerce.number().int().positive().default(120),
      // MCP requests handled at once; more are answered 503
      MCP_CONCURRENCY: z.coerce.number().int().positive().default(32),
      ...bugsnagEnv,
      ...logEnv,
    })
    .superRefine((values, ctx) => {
      requireWhen(values, ctx, 'BUGSNAG_ENABLED', 'BUGSNAG_API_KEY')
    }),
})

export const config = Object.freeze({
  http: { host: env.HOST, port: env.PORT },
  api: { url: env.MCP_API_URL.replace(/\/+$/, '') },
  publicHost: new URL(env.PUBLIC_URL).hostname,
  trustProxy: env.TRUST_PROXY,
  rateLimit: env.MCP_RATE_LIMIT,
  concurrency: env.MCP_CONCURRENCY,
  bugsnag: { enabled: env.BUGSNAG_ENABLED, apiKey: env.BUGSNAG_API_KEY },
  log: { level: env.LOG_LEVEL },
})
