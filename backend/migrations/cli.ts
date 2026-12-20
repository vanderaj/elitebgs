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

// Running a migration from the command line: connect with the backend's MONGO_URL, MONGO_USER
// and MONGO_PASSWORD, run up() (with --dry-run, only count), and print its report.

import type { Db } from 'mongodb'

export type Log = (message: string) => void

/** Run `up` against the configured database; `failed` marks a report that should exit 1. */
export async function runFromCommandLine<TReport>(
  up: (db: Db, options: { dryRun: boolean }) => Promise<TReport>,
  failed: (report: TReport) => boolean = () => false,
): Promise<void> {
  // Loaded here, not at the top: tests import the migrations without the backend's
  // configuration, and eddn_listener's tests without its node_modules
  const { config } = await import('../src/config.ts')
  const { MongoClient } = await import('mongodb')
  const dryRun = process.argv.includes('--dry-run')
  const client = new MongoClient(
    config.mongo.url,
    config.mongo.user ? { auth: { username: config.mongo.user, password: config.mongo.password ?? '' } } : {},
  )
  try {
    await client.connect()
    const report = await up(client.db(), { dryRun })
    console.log(JSON.stringify(report, null, 2))
    if (failed(report)) process.exitCode = 1
  } catch (err) {
    console.error(err)
    process.exitCode = 1
  } finally {
    await client.close()
  }
}
