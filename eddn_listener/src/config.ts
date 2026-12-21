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
  service: 'eddn_listener',
  dir: path.join(import.meta.dirname, '..'),
  schema: z
    .object({
      // The HTTP port only serves /health: keep it on localhost unless a monitor elsewhere needs it
      ...httpEnv('3013'),
      // The EDDN relay to subscribe to. Only tests point it elsewhere.
      EDDN_RELAY: z
        .string()
        .regex(/^tcp:\/\/[^\s/]+:\d+$/, { error: 'must be tcp://host:port' })
        .default('tcp://eddn.edcd.io:9500'),
      // Messages processed at once: each holds a database connection, so keep it below the pool
      EDDN_CONCURRENCY: z.coerce.number().int().min(1).default(8),
      // Messages that may wait for a free slot; more are dropped and counted (EDDN repeats itself)
      EDDN_QUEUE_LIMIT: z.coerce.number().int().min(0).default(500),
      ...postgresEnv,
      ...bugsnagEnv,
      ...logEnv,
    })
    .superRefine((values, ctx) => {
      requireWhen(values, ctx, 'BUGSNAG_ENABLED', 'BUGSNAG_API_KEY')
      // Leave the pool (default 10) a connection for /health and the configs row
      const pool = values.POSTGRES_MAX_CONNECTIONS ?? 10
      if (values.EDDN_CONCURRENCY >= pool) {
        ctx.addIssue({
          code: 'custom',
          path: ['EDDN_CONCURRENCY'],
          message: `must be less than POSTGRES_MAX_CONNECTIONS (${String(pool)})`,
        })
      }
    }),
})

export const config = Object.freeze({
  http: { host: env.HOST, port: env.PORT },
  eddn: { relay: env.EDDN_RELAY, concurrency: env.EDDN_CONCURRENCY, queueLimit: env.EDDN_QUEUE_LIMIT },
  database: databaseSettings(env, 'elitebgs-eddn-listener'),
  bugsnag: { enabled: env.BUGSNAG_ENABLED, apiKey: env.BUGSNAG_API_KEY },
  log: { level: env.LOG_LEVEL },
})
