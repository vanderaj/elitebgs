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
const production = process.env.NODE_ENV === 'production'

// The site's address as browsers see it: scheme, host (and port), and the path the site is
// served under when it shares a domain (https://example.org/elitebgs). Kept without a
// trailing slash, so paths are appended as `${publicUrl}/auth/...`.
const publicUrl = z
  .url()
  .transform((v) => new URL(v))
  .refine((u) => !u.search && !u.hash && !u.username && !u.password, {
    error: 'must be a scheme and host, and optionally a path, such as https://bgs.example.org',
  })
  .refine((u) => /^(\/[A-Za-z0-9._~-]+)*\/?$/.test(u.pathname), {
    error: 'has a path with characters other than letters, digits and . _ ~ -',
  })
  .refine((u) => !production || u.protocol === 'https:', { error: 'must use https in production' })
  .transform((u) => `${u.origin}${u.pathname.replace(/\/$/, '')}`)

const schema = z
  .object({
    // Where the HTTP server listens. Keep it on localhost behind the reverse proxy.
    HOST: z.string().min(1).default('127.0.0.1'),
    PORT: z.string().min(1).default('3011'),
    MONGO_URL: z.string().min(1),
    MONGO_USER: z.string().optional(),
    MONGO_PASSWORD: z.string().optional(),

    // Where the site is served, e.g. https://bgs.example.org. Builds the Discord OAuth callback
    // (<PUBLIC_URL>/auth/discord/callback) and the API server URL in the served OpenAPI spec.
    PUBLIC_URL: production ? publicUrl : publicUrl.default('http://localhost:3010'),
    SESSION_SECRET: z.string().min(32, 'must be at least 32 characters'),
    // Express 'trust proxy': which peers may set X-Forwarded-For (client IP for rate limits).
    // Accepts true/false, a hop count, or address/subnet names such as 'loopback' or '10.0.0.0/8'.
    TRUST_PROXY: z
      .string()
      .min(1)
      .default('loopback')
      .transform((v) => (v === 'true' ? true : v === 'false' ? false : /^\d+$/.test(v) ? Number(v) : v)),
    // Requests per client IP per 15 minutes to the login, account and admin routes
    ACCOUNT_RATE_LIMIT: z.coerce.number().int().positive().default(300),
    // Requests per client IP per minute to the public API under /api
    API_RATE_LIMIT: z.coerce.number().int().positive().default(300),
    DISCORD_CLIENT_ID: z.string().min(1),
    DISCORD_CLIENT_SECRET: z.string().min(1),

    GUILD_BOT_ENABLED: bool.prefault('false'),
    GUILD_BOT_URL: z.url().optional(),
    // Shared with guild_bot, which rejects /new-member calls without it
    // An empty value (as in .env.example) means unset
    GUILD_BOT_SECRET: z.preprocess(
      (v) => (v === '' ? undefined : v),
      z.string().min(32, 'must be at least 32 characters (openssl rand -hex 32)').optional(),
    ),

    REDIS_ENABLED: bool.prefault('false'),
    REDIS_URL: z.url().optional(),
    REDIS_CACHE_TTL: z.coerce.number().int().positive().default(300),

    BUGSNAG_ENABLED: bool.prefault('false'),
    BUGSNAG_API_KEY: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    const requireWhen = (flag: keyof typeof env, key: keyof typeof env) => {
      if (env[flag] && !env[key]) ctx.addIssue({ code: 'custom', path: [key], message: `required when ${flag}=true` })
    }
    requireWhen('GUILD_BOT_ENABLED', 'GUILD_BOT_URL')
    requireWhen('GUILD_BOT_ENABLED', 'GUILD_BOT_SECRET')
    requireWhen('REDIS_ENABLED', 'REDIS_URL')
    requireWhen('BUGSNAG_ENABLED', 'BUGSNAG_API_KEY')
  })

const parsed = schema.safeParse(process.env)
if (!parsed.success) {
  console.error(formatConfigError('backend', parsed.error))
  process.exit(1)
}
const env = parsed.data

export const config = Object.freeze({
  http: { host: env.HOST, port: env.PORT },
  mongo: { url: env.MONGO_URL, user: env.MONGO_USER, password: env.MONGO_PASSWORD },
  publicUrl: env.PUBLIC_URL,
  sessionSecret: env.SESSION_SECRET,
  trustProxy: env.TRUST_PROXY,
  accountRateLimit: env.ACCOUNT_RATE_LIMIT,
  apiRateLimit: env.API_RATE_LIMIT,
  discord: { clientId: env.DISCORD_CLIENT_ID, clientSecret: env.DISCORD_CLIENT_SECRET },
  guildBot: { enabled: env.GUILD_BOT_ENABLED, url: env.GUILD_BOT_URL, secret: env.GUILD_BOT_SECRET },
  redis: { enabled: env.REDIS_ENABLED, url: env.REDIS_URL, ttl: env.REDIS_CACHE_TTL },
  bugsnag: { enabled: env.BUGSNAG_ENABLED, apiKey: env.BUGSNAG_API_KEY },
})
