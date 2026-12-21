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

// Shared by the tests and write-fixtures.ts: a scratch MongoDB database and a scratch
// PostgreSQL schema, and the old MongoDB fixtures copied from one to the other.

import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { EJSON } from 'bson'
import { MongoClient, type Db } from 'mongodb'

import { databaseSettings, type OpenDatabase } from '@elitebgs/db'
import { dumpRows, freshSchema, type TableRows } from '@elitebgs/db/testing'

import { loadEnv } from '../../../shared/load-env.js'
import { copyDatabase, type CopyReport } from '../src/copy.ts'

export const repoRoot = path.join(import.meta.dirname, '..', '..', '..')
/** The MongoDB fixtures as the backend used them before the move (Extended JSON). */
export const mongoFixturesDir = path.join(import.meta.dirname, 'fixtures', 'mongo')
/** The PostgreSQL fixtures every package's tests load: what the copy makes of the above. */
export const tableFixturesDir = path.join(repoRoot, 'test', 'fixtures', 'db')

// A database the development MongoDB user may write to (and CI's throwaway MongoDB has)
const MONGO_TEST_DB = 'elite_bgs_test'
const PG_TEST_SCHEMA = 'test_mongo_to_postgres'

/** Connect to the scratch MongoDB database and empty it. */
export async function scratchMongo(): Promise<{ client: MongoClient; db: Db }> {
  loadEnv(path.join(import.meta.dirname, '..'))
  const url = new URL(process.env.MONGO_URL ?? 'mongodb://127.0.0.1:27017')
  url.pathname = `/${MONGO_TEST_DB}`
  const user = process.env.MONGO_USER
  const password = process.env.MONGO_PASSWORD
  const client = new MongoClient(url.toString(), {
    serverSelectionTimeoutMS: 5000,
    ...(user ? { auth: { username: user, ...(password === undefined ? {} : { password }) } } : {}),
  })
  await client.connect()
  const db = client.db()
  if (db.databaseName !== MONGO_TEST_DB) throw new Error(`Refusing to use ${db.databaseName}`)
  // (collection by collection: readWrite users may drop collections but not databases)
  for (const { name } of await db.listCollections({}, { nameOnly: true }).toArray()) {
    if (!name.startsWith('system.')) await db.collection(name).drop()
  }
  return { client, db }
}

/** A fresh PostgreSQL schema for the copy. */
export async function scratchPostgres(): Promise<OpenDatabase> {
  loadEnv(path.join(import.meta.dirname, '..'))
  const url = process.env.POSTGRES_URL
  if (!url) throw new Error('POSTGRES_URL is not set (see .env.example)')
  return freshSchema({
    ...databaseSettings(
      { POSTGRES_URL: url, POSTGRES_USER: process.env.POSTGRES_USER, POSTGRES_PASSWORD: process.env.POSTGRES_PASSWORD },
      'elitebgs-mongo-to-postgres-test',
    ),
    schema: PG_TEST_SCHEMA,
  })
}

/** Insert every Extended JSON fixture file into db (collection = file name). */
export async function loadMongoFixtures(db: Db, dir = mongoFixturesDir): Promise<void> {
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.json'))) {
    const docs = EJSON.parse(readFileSync(path.join(dir, file), 'utf8'), { relaxed: false }) as Record<
      string,
      unknown
    >[]
    if (docs.length > 0) await db.collection(path.basename(file, '.json')).insertMany(docs)
  }
}

/** Copy the MongoDB fixtures into a fresh schema; returns the rows written and the report. */
export async function copyFixtures(): Promise<{ rows: Required<TableRows>; report: CopyReport }> {
  const { client, db } = await scratchMongo()
  const target = await scratchPostgres()
  try {
    await loadMongoFixtures(db)
    const report = await copyDatabase({ mongo: db, target, log: () => undefined })
    return { rows: await dumpRows(target.pool), report }
  } finally {
    await client.close()
    await target.close()
  }
}
