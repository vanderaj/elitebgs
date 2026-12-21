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

// Loading and checking a service's settings: the pieces every service's config.ts shares.

import { z } from 'zod'

import { formatConfigError, loadEnv } from './env.ts'

/** 'true' or 'false', as a boolean. */
export const bool = z.enum(['true', 'false']).transform((value) => value === 'true')

/**
 * Where a service's HTTP server listens. Keep it on localhost: behind the reverse proxy for
 * the backend, and only for /health (and guild_bot's /new-member) elsewhere.
 */
export function httpEnv(defaultPort: string) {
  return {
    HOST: z.string().min(1).default('127.0.0.1'),
    PORT: z.string().min(1).default(defaultPort),
  }
}

/** Crash reporting: off unless BUGSNAG_ENABLED=true, which then needs BUGSNAG_API_KEY. */
export const bugsnagEnv = {
  BUGSNAG_ENABLED: bool.prefault('false'),
  BUGSNAG_API_KEY: z.string().optional(),
}

/** In a superRefine: report `key` as missing when `flag` is on and `key` has no value. */
export function requireWhen<T extends object>(env: T, ctx: z.RefinementCtx, flag: keyof T, key: keyof T): void {
  if (env[flag] && !env[key]) {
    ctx.addIssue({ code: 'custom', path: [String(key)], message: `required when ${String(flag)}=true` })
  }
}

export interface LoadConfigOptions<TSchema extends z.ZodType> {
  /** The service's name, for the error message */
  service: string
  /** The service's directory, for its own .env */
  dir: string
  schema: TSchema
}

/**
 * Fill process.env from the credential and .env files, then validate it. Invalid or missing
 * settings stop the process with a message that names them, never their values.
 */
export function loadConfig<TSchema extends z.ZodType>({
  service,
  dir,
  schema,
}: LoadConfigOptions<TSchema>): z.output<TSchema> {
  loadEnv(dir)
  const parsed = schema.safeParse(process.env)
  if (!parsed.success) {
    console.error(formatConfigError(service, parsed.error))
    process.exit(1)
  }
  return parsed.data
}
