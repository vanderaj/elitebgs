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

// The database settings every service reads from its environment, checked the same way.
// A service spreads postgresEnv into its own zod schema and passes the parsed values to
// databaseSettings().

import { z } from 'zod'

import type { DatabaseSettings } from './connect.ts'

export const postgresEnv = {
  // postgres://host:port/database (a password in the URL works too, but POSTGRES_PASSWORD
  // keeps it out of process listings and logs), or postgresql:///elite_bgs?host=/run/postgresql
  // to use the Unix socket
  POSTGRES_URL: z.string().regex(/^postgres(ql)?:\/\//, { error: 'must start with postgres:// or postgresql://' }),
  POSTGRES_USER: z.string().min(1).optional(),
  POSTGRES_PASSWORD: z.string().min(1).optional(),
  POSTGRES_SCHEMA: z
    .string()
    .regex(/^[a-z_][a-z0-9_]*$/, { error: 'must be a plain lowercase identifier' })
    .optional(),
  POSTGRES_MAX_CONNECTIONS: z.coerce.number().int().min(1).max(100).optional(),
}

type PostgresEnv = z.infer<z.ZodObject<typeof postgresEnv>>

/** The connection settings from parsed POSTGRES_* values. */
export function databaseSettings(env: PostgresEnv, applicationName: string): DatabaseSettings {
  return {
    url: env.POSTGRES_URL,
    user: env.POSTGRES_USER,
    password: env.POSTGRES_PASSWORD,
    schema: env.POSTGRES_SCHEMA,
    maxConnections: env.POSTGRES_MAX_CONNECTIONS,
    applicationName,
  }
}
