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

// Login sessions (stored by connect-pg-simple in the sessions table) and the database's health.

import connectPgSimple from 'connect-pg-simple'
import session from 'express-session'
import { sql, type SqlBool } from 'kysely'

import { databaseIsUp as poolIsUp } from '@elitebgs/db'

import { db, pool } from '../db.ts'

/** The session store: the backend's own connection pool, and the table the migrations create. */
export function createSessionStore(): session.Store {
  const PgStore = connectPgSimple(session)
  return new PgStore({
    pool,
    tableName: 'sessions',
    createTableIfMissing: false,
    // Expired sessions are deleted every 15 minutes
    pruneSessionInterval: 15 * 60,
  })
}

/** End every session signed in as this Discord user, on every device. */
export async function endSessionsOf(discordId: string): Promise<void> {
  // passport stores the Discord id as passport.user in the session's data
  // (the expression matches the sessions_user index)
  await db
    .deleteFrom('sessions')
    .where(sql<SqlBool>`sess -> 'passport' ->> 'user' = ${discordId}`)
    .execute()
}

/** How many sessions are signed in now (unexpired and holding a login). */
export async function countSignedInSessions(): Promise<number> {
  const row = await db
    .selectFrom('sessions')
    .select((eb) => eb.fn.countAll<string>().as('n'))
    .where('expire', '>', new Date())
    .where(sql<SqlBool>`sess -> 'passport' ->> 'user' is not null`)
    .executeTakeFirst()
  return Number(row?.n ?? 0)
}

/** Whether the database answers a trivial query within two seconds. */
export async function databaseIsUp(): Promise<boolean> {
  return poolIsUp(pool)
}
