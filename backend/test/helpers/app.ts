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

// Test harness: boots the real Express app against its own PostgreSQL schema (test_backend),
// loads the committed fixtures and pins the clock to the fixture capture time.

import crypto from 'node:crypto'
import path from 'node:path'

import signature from 'cookie-signature'
import type { Express } from 'express'
import { sql, type Kysely } from 'kysely'

import { databaseSettings, json, type Database, type UserId } from '@elitebgs/db'
import { freshSchema, loadRows, readFixtureRows, type TableRows } from '@elitebgs/db/testing'

import { loadEnv } from '@elitebgs/service/env'

const repoRoot = path.join(import.meta.dirname, '..', '..', '..')
const fixturesDir = path.join(repoRoot, 'test', 'fixtures', 'db')

export const TEST_SCHEMA = 'test_backend'

/** A fixture row: JSON, with timestamps as ISO strings. */
export type FixtureRow = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any -- fixtures are free-form test data

/** Each table's fixture rows. */
export type Fixtures = Record<keyof Required<TableRows>, FixtureRow[]>

/** The first item of a list from the fixtures; throws when there is none. */
export function first<T>(list: T[]): T {
  const [item] = list
  if (item === undefined) throw new Error('The fixtures have no such row')
  return item
}

export interface TestContext {
  app: Express
  /** the app's own database handle (the test schema) */
  db: Kysely<Database>
  fixtures: Fixtures
  now: Date
}

function configureEnv(): void {
  loadEnv(path.join(import.meta.dirname, '..', '..'))
  process.env.POSTGRES_SCHEMA = TEST_SCHEMA
  // Pin production behaviour (error format, host) and turn off external services.
  process.env.NODE_ENV = 'production'
  process.env.REDIS_ENABLED = 'false'
  process.env.BUGSNAG_ENABLED = 'false'
  process.env.GUILD_BOT_ENABLED = 'false'
  process.env.PUBLIC_URL = 'https://bgs.example.test'
  // The admin health page asks the other services: nothing listens on port 1, so they're
  // unreachable rather than whatever a developer has running
  process.env.EDDN_LISTENER_URL = 'http://127.0.0.1:1'
  process.env.TICK_LISTENER_URL = 'http://127.0.0.1:1'
  process.env.MCP_URL = 'http://127.0.0.1:1'
  process.env.GUILD_BOT_URL = 'http://127.0.0.1:1'
  // Defaults for what a developer's .env may leave out (or empty)
  const defaults = {
    SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
    DISCORD_CLIENT_ID: 'test-client-id',
    DISCORD_CLIENT_SECRET: 'test-client-secret',
  }
  for (const [key, value] of Object.entries(defaults)) {
    if ((process.env[key] ?? '') === '') process.env[key] = value
  }
}

/** The moment the fixtures were captured: one hour after the newest record. */
function fixtureNow(fixtures: Fixtures): Date {
  let newest = 0
  for (const rows of Object.values(fixtures)) {
    for (const row of rows) {
      const t = typeof row.updated_at === 'string' ? Date.parse(row.updated_at) : 0
      if (t > newest) newest = t
    }
  }
  return new Date(newest + 60 * 60 * 1000)
}

/** Reset the test schema to the fixtures, then boot the app. */
export async function startApp(): Promise<TestContext> {
  configureEnv()
  const url = process.env.POSTGRES_URL
  if (!url) throw new Error('POSTGRES_URL is not set (see .env.example)')
  const fixtures = readFixtureRows(fixturesDir) as Fixtures
  const setup = await freshSchema({
    ...databaseSettings(
      { POSTGRES_URL: url, POSTGRES_USER: process.env.POSTGRES_USER, POSTGRES_PASSWORD: process.env.POSTGRES_PASSWORD },
      'elitebgs-backend-test-setup',
    ),
    schema: TEST_SCHEMA,
  })
  try {
    await loadRows(setup, fixtures)
  } finally {
    await setup.close()
  }
  // Loaded after the environment is set: config.ts reads it once
  const { app } = await import('../../src/server.ts')
  const { db } = await import('../../src/db.ts')
  // A test file that imports the database before startApp would talk to the development data
  const { rows } = await sql<{ schema: string }>`select current_schema() as schema`.execute(db)
  if (rows[0]?.schema !== TEST_SCHEMA) {
    throw new Error(
      `The backend's database opened in schema ${String(rows[0]?.schema)}, not ${TEST_SCHEMA}: import src/ modules that reach the database only after startApp()`,
    )
  }
  return { app, db, fixtures, now: fixtureNow(fixtures) }
}

export interface TestUser {
  _id: UserId
  id: string
  username: string
  discriminator: string
  avatar: null
  access: string
  factions: []
  systems: []
  stations: []
}

/** Create a user and a logged-in session for it; returns the Cookie header value. */
export async function loginAs(
  db: Kysely<Database>,
  user: { access?: 'NORMAL' | 'BANNED' | 'ADMIN'; id?: string; username?: string; reuse?: boolean } = {},
): Promise<{ cookie: string; user: TestUser }> {
  const discordId = user.id ?? String(100000000000000000n + BigInt(Math.floor(Math.random() * 1e9)))
  // reuse: a second session (another device) for a user already inserted with that id
  const stored = user.reuse
    ? await db.selectFrom('users').select('_id').where('id', '=', discordId).executeTakeFirstOrThrow()
    : await db
        .insertInto('users')
        .values({
          id: discordId,
          username: user.username ?? 'TestCmdr',
          discriminator: '0001',
          avatar: null,
          access: user.access ?? 'NORMAL',
        })
        .returning('_id')
        .executeTakeFirstOrThrow()
  const doc: TestUser = {
    _id: stored._id,
    id: discordId,
    username: user.username ?? 'TestCmdr',
    discriminator: '0001',
    avatar: null,
    access: user.access ?? 'NORMAL',
    factions: [],
    systems: [],
    stations: [],
  }
  const sid = crypto.randomBytes(24).toString('hex')
  const expire = new Date(Date.now() + 24 * 60 * 60 * 1000)
  await db
    .insertInto('sessions')
    .values({
      sid,
      expire,
      sess: json({
        cookie: { originalMaxAge: 86400000, expires: expire.toISOString(), httpOnly: true, path: '/' },
        passport: { user: doc.id },
      }),
    })
    .execute()
  const secret = process.env.SESSION_SECRET ?? ''
  // An https site with a domain to itself (PUBLIC_URL above) names its cookie __Host-EliteBGS
  return { cookie: `__Host-EliteBGS=${encodeURIComponent(`s:${signature.sign(sid, secret)}`)}`, user: doc }
}

export async function stopApp(): Promise<void> {
  const { closeDb } = await import('../../src/db.ts')
  await closeDb()
}
