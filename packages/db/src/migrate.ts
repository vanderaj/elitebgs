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

// Schema migrations: the SQL files in packages/db/migrations, applied in name order, each
// once, each in its own transaction. schema_migrations records which have run.
//
// Run them with `npm run db:migrate` (deploy.sh does it before switching releases); the
// services only check at startup that none is pending.

import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

import type pg from 'pg'

export const MIGRATIONS_DIR = path.join(import.meta.dirname, '..', 'migrations')

// One migration run at a time per database, whichever process starts it
const LOCK_KEY = 'elitebgs-schema-migrations'

const CREATE_TABLE = `CREATE TABLE IF NOT EXISTS schema_migrations (
  name text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
)`

/** The migration files, in the order they apply. */
export async function migrationNames(dir = MIGRATIONS_DIR): Promise<string[]> {
  return (await readdir(dir)).filter((name) => name.endsWith('.sql')).sort()
}

async function appliedNames(client: pg.PoolClient | pg.Pool): Promise<Set<string>> {
  const exists = await client.query<{ found: boolean }>(`SELECT to_regclass('schema_migrations') IS NOT NULL AS found`)
  if (exists.rows[0]?.found !== true) return new Set()
  const { rows } = await client.query<{ name: string }>('SELECT name FROM schema_migrations')
  return new Set(rows.map((row) => row.name))
}

/** The migrations not yet applied to this database, in order. */
export async function pendingMigrations(pool: pg.Pool, dir = MIGRATIONS_DIR): Promise<string[]> {
  const applied = await appliedNames(pool)
  return (await migrationNames(dir)).filter((name) => !applied.has(name))
}

/** Apply every pending migration; returns the names applied. */
export async function migrate(
  pool: pg.Pool,
  { dir = MIGRATIONS_DIR, log = console.log }: { dir?: string; log?: (message: string) => void } = {},
): Promise<string[]> {
  const client = await pool.connect()
  try {
    await client.query('SELECT pg_advisory_lock(hashtext($1))', [LOCK_KEY])
    try {
      await client.query(CREATE_TABLE)
      const applied = await appliedNames(client)
      const done: string[] = []
      for (const name of await migrationNames(dir)) {
        if (applied.has(name)) continue
        const sql = await readFile(path.join(dir, name), 'utf8')
        log(`Applying migration ${name}`)
        await client.query('BEGIN')
        try {
          // No parameters: pg sends it with the simple protocol, which runs every statement
          await client.query(sql)
          await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name])
          await client.query('COMMIT')
        } catch (err) {
          await client.query('ROLLBACK')
          throw new Error(`Migration ${name} failed: ${err instanceof Error ? err.message : String(err)}`, {
            cause: err,
          })
        }
        done.push(name)
      }
      return done
    } finally {
      await client.query('SELECT pg_advisory_unlock(hashtext($1))', [LOCK_KEY])
    }
  } finally {
    client.release()
  }
}

/** Throw, naming them, when migrations are pending: a service must not run on an old schema. */
export async function assertMigrated(pool: pg.Pool, dir = MIGRATIONS_DIR): Promise<void> {
  const pending = await pendingMigrations(pool, dir)
  if (pending.length > 0) {
    throw new Error(`The database needs migrating (npm run db:migrate): ${pending.join(', ')} pending`)
  }
}
