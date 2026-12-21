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

// The listener's database: one connection pool, opened when this module loads. The data
// module (src/data/listener.ts) is its only user.

import { assertMigrated, openDatabase, safeUrl } from '@elitebgs/db'

import { reportError } from './bugsnag.ts'
import { config } from './config.ts'

const opened = openDatabase(config.database)

export const db = opened.db
export const pool = opened.pool

/**
 * Check the database once at startup: reachable, and migrated to this release's schema.
 * Returns whether it is; a failure is logged and reported, not thrown (pg reconnects on the
 * next query, and /health shows the messages failing meanwhile).
 */
export async function connectDb(): Promise<boolean> {
  process.once('SIGINT', () => {
    void closeDb().then(() => {
      console.log(`Connection to ${safeUrl(config.database.url)} closed via app termination`)
      process.exit(0)
    })
  })
  try {
    await assertMigrated(pool)
    console.log(`Connected to ${safeUrl(config.database.url)}`)
    return true
  } catch (err) {
    reportError(err)
    console.error(`Database check failed: ${err instanceof Error ? err.message : String(err)}`)
    return false
  }
}

export async function closeDb(): Promise<void> {
  await opened.close()
}
