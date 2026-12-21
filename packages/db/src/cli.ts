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

// npm run db:migrate | npm run db:status
//
// Applies pending migrations, or lists them, using the same POSTGRES_* settings as the
// services ($CREDENTIALS_DIRECTORY/secrets.env, then packages/db/.env, then the root .env;
// deploy.sh passes the backend's credentials).

import path from 'node:path'

import { z } from 'zod'

import { formatConfigError, loadEnv } from '../../../shared/load-env.js'
import { openDatabase, safeUrl } from './connect.ts'
import { databaseSettings, postgresEnv } from './env.ts'
import { migrate, pendingMigrations } from './migrate.ts'

loadEnv(path.join(import.meta.dirname, '..'))

const parsed = z.object(postgresEnv).safeParse(process.env)
if (!parsed.success) {
  console.error(formatConfigError('db', parsed.error))
  process.exit(1)
}

const command = process.argv[2]
const { pool, close } = openDatabase(databaseSettings(parsed.data, 'elitebgs-migrate'))
try {
  if (command === 'migrate') {
    const applied = await migrate(pool)
    console.log(
      applied.length === 0
        ? `${safeUrl(parsed.data.POSTGRES_URL)}: up to date`
        : `${safeUrl(parsed.data.POSTGRES_URL)}: applied ${String(applied.length)} migration(s)`,
    )
  } else if (command === 'status') {
    const pending = await pendingMigrations(pool)
    console.log(pending.length === 0 ? 'No pending migrations' : `Pending: ${pending.join(', ')}`)
    process.exitCode = pending.length === 0 ? 0 : 3
  } else {
    console.error('usage: node src/cli.ts migrate|status')
    process.exitCode = 2
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err)
  process.exitCode = 1
} finally {
  await close()
}
