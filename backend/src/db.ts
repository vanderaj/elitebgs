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

// The backend's database: one connection pool, opened when this module loads. The data
// modules (src/data/*) are the only users of `db` and `pool`.

import { assertMigrated, openDatabase, safeUrl } from '@elitebgs/db'

import { config } from './config.ts'
import { logger } from './log.ts'

const opened = openDatabase(config.database)

export const db = opened.db
export const pool = opened.pool

/**
 * The start-up check: the database answers and has this release's schema. Throws otherwise,
 * and the lifecycle then stops the service (systemd retries it).
 */
export async function checkDatabase(): Promise<void> {
  await assertMigrated(pool)
  logger.info(`Connected to ${safeUrl(config.database.url)}`)
}

export async function closeDb(): Promise<void> {
  await opened.close()
}
