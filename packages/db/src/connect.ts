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

// Opening and closing the connection pool. Each service opens one database at startup
// (its src/db.ts) and passes it to its data modules.

import { Kysely, PostgresDialect } from 'kysely'
import pg from 'pg'
import { parse } from 'pg-connection-string'

import type { Database } from './schema.ts'

/** Where the database is and how to sign in; the services read these from POSTGRES_*. */
export interface DatabaseSettings {
  /** postgres://host:port/database, or postgresql:///database?host=/run/postgresql for a Unix socket */
  url: string
  /** when not in the URL; leave both out for peer authentication over a Unix socket */
  user?: string | undefined
  password?: string | undefined
  /** the schema the tables are in (default public; the tests use one each) */
  schema?: string | undefined
  /** at most this many connections (default 10) */
  maxConnections?: number | undefined
  /** shown in pg_stat_activity, so an administrator can tell the services apart */
  applicationName: string
}

/** The open database: Kysely for queries, the pool for the few things Kysely can't do. */
export interface OpenDatabase {
  db: Kysely<Database>
  pool: pg.Pool
  /** Wait for running queries, then close every connection. */
  close: () => Promise<void>
}

// A schema name goes into the search_path option unquoted; allow plain identifiers only
const SCHEMA_NAME = /^[a-z_][a-z0-9_]*$/

/** Open a connection pool. No connection is made until the first query. */
export function openDatabase(settings: DatabaseSettings): OpenDatabase {
  const schema = settings.schema ?? 'public'
  if (!SCHEMA_NAME.test(schema)) throw new Error(`Invalid schema name ${schema}`)
  // Parsed here rather than passed as connectionString: pg lets a connection string override
  // user and password given beside it, even when the URL has neither
  const fromUrl = parse(settings.url)
  const pool = new pg.Pool({
    ...(fromUrl.host ? { host: fromUrl.host } : {}),
    ...(fromUrl.port ? { port: Number(fromUrl.port) } : {}),
    ...(fromUrl.database ? { database: fromUrl.database } : {}),
    ...(fromUrl.user ? { user: fromUrl.user } : {}),
    ...(fromUrl.password ? { password: fromUrl.password } : {}),
    ...(fromUrl.ssl === undefined ? {} : { ssl: fromUrl.ssl as pg.PoolConfig['ssl'] }),
    ...(settings.user === undefined ? {} : { user: settings.user }),
    ...(settings.password === undefined ? {} : { password: settings.password }),
    max: settings.maxConnections ?? 10,
    application_name: settings.applicationName,
    // Every query in the right schema, and none runs for more than a minute (the API's limit)
    options: `-c search_path=${schema} -c statement_timeout=60000`,
  })
  // An idle connection that fails (a database restart) is dropped from the pool and the
  // next query opens a new one; without a listener the error would crash the process.
  pool.on('error', (err) => {
    console.error(`PostgreSQL: idle connection failed: ${err.message}`)
  })
  const db = new Kysely<Database>({ dialect: new PostgresDialect({ pool }) })
  return {
    db,
    pool,
    close: async () => {
      // Kysely's destroy ends the pool too
      await db.destroy()
    },
  }
}

/** The URL without a password in it, for log messages. */
export function safeUrl(url: string): string {
  return url.replace(/\/\/([^:@/]*):[^@/]*@/, '//$1:***@')
}

/** Whether the database answers a trivial query within two seconds. */
export async function databaseIsUp(pool: pg.Pool): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined
  try {
    await Promise.race([
      pool.query('SELECT 1'),
      new Promise((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error('timeout'))
        }, 2000)
      }),
    ])
    return true
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}
