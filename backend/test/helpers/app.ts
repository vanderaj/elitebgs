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

// Test harness: boots the real Express app against the elite_bgs_test database,
// loads the committed fixtures and pins the clock to the fixture capture time.

import crypto from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

import signature from 'cookie-signature'
import type { Express } from 'express'
import mongoose from 'mongoose'

import { loadEnv } from '../../../shared/load-env.js'

const require = createRequire(import.meta.url)
const repoRoot = path.join(import.meta.dirname, '..', '..', '..')
const fixturesDir = path.join(repoRoot, 'test', 'fixtures', 'db')
const { fromExtendedJson } = require(path.join(repoRoot, 'tools', 'fixtures', 'ejson')) as {
  fromExtendedJson: (doc: unknown, objectId: typeof mongoose.mongo.ObjectId) => mongoose.mongo.Document
}

const TEST_DB = 'elite_bgs_test'

/** A fixture document in Extended JSON ($oid, $date), as committed. */
export type FixtureDoc = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any -- fixtures are free-form test data

/** Each collection's fixture documents, by collection name. */
/** The first item of a list from the fixtures; throws when there is none. */
export function first<T>(list: T[]): T {
  const [item] = list
  if (item === undefined) throw new Error('The fixtures have no such document')
  return item
}

export type Fixtures = Record<string, FixtureDoc[]> & {
  ebgsfactionv5: FixtureDoc[]
  ebgssystemv5: FixtureDoc[]
  ebgsstationv5: FixtureDoc[]
  ticktimesv4: FixtureDoc[]
}

export interface TestContext {
  app: Express
  db: mongoose.mongo.Db
  fixtures: Fixtures
  now: Date
}

function configureEnv(): void {
  loadEnv(path.join(import.meta.dirname, '..', '..'))
  const url = new URL(process.env.MONGO_URL ?? 'mongodb://127.0.0.1:27017')
  url.pathname = `/${TEST_DB}`
  process.env.MONGO_URL = url.toString()
  // Pin production behaviour (error format, host) and turn off external services.
  process.env.NODE_ENV = 'production'
  process.env.REDIS_ENABLED = 'false'
  process.env.BUGSNAG_ENABLED = 'false'
  process.env.GUILD_BOT_ENABLED = 'false'
  process.env.PUBLIC_URL = 'https://bgs.example.test'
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

function readFixtures(): Fixtures {
  const out: Record<string, FixtureDoc[]> = {}
  for (const file of fs.readdirSync(fixturesDir).filter((f) => f.endsWith('.json'))) {
    out[path.basename(file, '.json')] = JSON.parse(
      fs.readFileSync(path.join(fixturesDir, file), 'utf8'),
    ) as FixtureDoc[]
  }
  for (const name of ['ebgsfactionv5', 'ebgssystemv5', 'ebgsstationv5', 'ticktimesv4']) out[name] ??= []
  return out as Fixtures
}

/** The moment the fixtures were captured: one hour after the newest record. */
function fixtureNow(fixtures: Fixtures): Date {
  let newest = 0
  for (const docs of Object.values(fixtures)) {
    for (const doc of docs) {
      const date = (doc.updated_at as { $date?: string } | undefined)?.$date
      const t = date ? Date.parse(date) : 0
      if (t > newest) newest = t
    }
  }
  return new Date(newest + 60 * 60 * 1000)
}

async function waitForConnection(): Promise<void> {
  if (mongoose.connection.readyState === mongoose.ConnectionStates.connected) return
  await new Promise((resolve, reject) => {
    mongoose.connection.once('connected', resolve)
    mongoose.connection.once('error', reject)
  })
}

/** Boot the app and reset the test database to the fixtures. */
export async function startApp(): Promise<TestContext> {
  configureEnv()
  // Loaded after the environment is set: config.ts reads it once. Every model is defined
  // now, before the tests fake Date (a schema built after that would see the fake class
  // and reject `type: Date`).
  const { app } = await import('../../src/server.ts')
  await waitForConnection()
  const db = mongoose.connection.db
  if (!db) throw new Error('Not connected')
  if (db.databaseName !== TEST_DB) throw new Error(`Refusing to run tests against ${db.databaseName}`)

  const fixtures = readFixtures()
  for (const { name } of await db.listCollections().toArray()) {
    if (!name.startsWith('system.')) await db.collection(name).deleteMany({})
  }
  for (const [name, docs] of Object.entries(fixtures)) {
    if (docs.length) await db.collection(name).insertMany(docs.map((d) => fromExtendedJson(d, mongoose.mongo.ObjectId)))
  }
  return { app, db, fixtures, now: fixtureNow(fixtures) }
}

export interface TestUser {
  _id: mongoose.mongo.ObjectId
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
  db: mongoose.mongo.Db,
  user: { access?: string; id?: string; username?: string; reuse?: boolean } = {},
): Promise<{ cookie: string; user: TestUser }> {
  const doc: TestUser = {
    _id: new mongoose.mongo.ObjectId(),
    id: user.id ?? String(100000000000000000n + BigInt(Math.floor(Math.random() * 1e9))),
    username: user.username ?? 'TestCmdr',
    discriminator: '0001',
    avatar: null,
    access: user.access ?? 'NORMAL',
    factions: [],
    systems: [],
    stations: [],
  }
  // reuse: a second session (another device) for a user already inserted with that id
  if (!user.reuse) await db.collection('ebgsusers').insertOne(doc)
  const sid = crypto.randomBytes(24).toString('hex')
  const expires = new Date(Date.now() + 24 * 60 * 60 * 1000)
  await db.collection<{ _id: string; expires: Date; session: string }>('sessions').insertOne({
    _id: sid,
    expires,
    session: JSON.stringify({
      cookie: { originalMaxAge: 86400000, expires: expires.toISOString(), httpOnly: true, path: '/' },
      passport: { user: doc.id },
    }),
  })
  const secret = process.env.SESSION_SECRET ?? ''
  return { cookie: `EliteBGS=${encodeURIComponent(`s:${signature.sign(sid, secret)}`)}`, user: doc }
}

export async function stopApp(): Promise<void> {
  await mongoose.connection.close()
}
