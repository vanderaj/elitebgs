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

// npm start -w tools/mongo-to-postgres -- [--dry-run] [--report report.json] [--batch 1000]
//
// Copies the MongoDB database named by MONGO_URL (with MONGO_USER and MONGO_PASSWORD) into
// the PostgreSQL database named by POSTGRES_* (the services' settings), which must be
// migrated (npm run db:migrate) and empty. MongoDB is only read. Stop the eddn_listener and
// tick_listener first, so nothing changes while it copies. Steps: docs/ops/migrate-from-mongodb.md.

import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'

import { MongoClient } from 'mongodb'
import { z } from 'zod'

import { assertMigrated, databaseSettings, openDatabase, postgresEnv, safeUrl } from '@elitebgs/db'

import { formatConfigError, loadEnv } from '../../../shared/load-env.js'
import { copyDatabase } from './copy.ts'

loadEnv(path.join(import.meta.dirname, '..'))

const { values: args } = parseArgs({
  options: {
    'dry-run': { type: 'boolean', default: false },
    report: { type: 'string' },
    batch: { type: 'string', default: '1000' },
  },
})

const parsed = z
  .object({
    ...postgresEnv,
    MONGO_URL: z.string().regex(/^mongodb(\+srv)?:\/\//, { error: 'must start with mongodb://' }),
    MONGO_USER: z.string().min(1).optional(),
    MONGO_PASSWORD: z.string().min(1).optional(),
  })
  .safeParse(process.env)
if (!parsed.success) {
  console.error(formatConfigError('mongo-to-postgres', parsed.error))
  process.exit(1)
}
const env = parsed.data
const batchSize = Number(args.batch)
if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 10000) {
  console.error('--batch must be a whole number from 1 to 10000')
  process.exit(2)
}

// The copy only ever reads from MongoDB (find, findOne); a read-only user is enough
const mongo = new MongoClient(
  env.MONGO_URL,
  env.MONGO_USER === undefined
    ? {}
    : {
        auth: {
          username: env.MONGO_USER,
          ...(env.MONGO_PASSWORD === undefined ? {} : { password: env.MONGO_PASSWORD }),
        },
      },
)
const target = openDatabase(databaseSettings(env, 'elitebgs-mongo-to-postgres'))
const started = Date.now()
try {
  await mongo.connect()
  await assertMigrated(target.pool)
  const source = mongo.db()
  console.log(
    `${args['dry-run'] ? 'Dry run: reading' : 'Copying'} ${source.databaseName} into ${safeUrl(env.POSTGRES_URL)}`,
  )
  const report = await copyDatabase({ mongo: source, target, dryRun: args['dry-run'], batchSize })
  const summary = { ...report, seconds: Math.round((Date.now() - started) / 1000) }
  console.log(JSON.stringify(summary, null, 2))
  if (args.report) await writeFile(args.report, `${JSON.stringify(summary, null, 2)}\n`)
} catch (err) {
  console.error(err instanceof Error ? err.message : err)
  process.exitCode = 1
} finally {
  await mongo.close()
  await target.close()
}
