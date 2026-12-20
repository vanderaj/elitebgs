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

'use strict'

// Test harness: boots the real Express app against the elite_bgs_test database,
// loads the committed fixtures and pins the clock to the fixture capture time.

const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const repoRoot = path.join(__dirname, '..', '..', '..')
const fixturesDir = path.join(repoRoot, 'test', 'fixtures', 'db')
const { loadEnv } = require(path.join(repoRoot, 'shared', 'load-env'))
const { fromExtendedJson } = require(path.join(repoRoot, 'tools', 'fixtures', 'ejson'))

const TEST_DB = 'elite_bgs_test'

function configureEnv() {
  loadEnv(path.join(__dirname, '..', '..'))
  const url = new URL(process.env.MONGO_URL)
  url.pathname = `/${TEST_DB}`
  process.env.MONGO_URL = url.toString()
  // Pin production behaviour (error format, host) and turn off external services.
  process.env.NODE_ENV = 'production'
  process.env.REDIS_ENABLED = 'false'
  process.env.BUGSNAG_ENABLED = 'false'
  process.env.GUILD_BOT_ENABLED = 'false'
  process.env.SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex')
  process.env.DISCORD_CLIENT_ID = process.env.DISCORD_CLIENT_ID || 'test-client-id'
  process.env.DISCORD_CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET || 'test-client-secret'
}

function readFixtures() {
  const out = {}
  for (const file of fs.readdirSync(fixturesDir).filter((f) => f.endsWith('.json'))) {
    out[path.basename(file, '.json')] = JSON.parse(fs.readFileSync(path.join(fixturesDir, file), 'utf8'))
  }
  return out
}

/** The moment the fixtures were captured: one hour after the newest record. */
function fixtureNow(fixtures) {
  let newest = 0
  for (const docs of Object.values(fixtures)) {
    for (const doc of docs) {
      const t = doc.updated_at?.$date ? Date.parse(doc.updated_at.$date) : 0
      if (t > newest) newest = t
    }
  }
  return new Date(newest + 60 * 60 * 1000)
}

async function waitForConnection(mongoose) {
  if (mongoose.connection.readyState === 1) return
  await new Promise((resolve, reject) => {
    mongoose.connection.once('connected', resolve)
    mongoose.connection.once('error', reject)
  })
}

/**
 * Boot the app and reset the test database to the fixtures.
 *
 * @returns {Promise<{ app: import('express').Express, mongoose: object, fixtures: object, now: Date }>}
 */
async function startApp() {
  configureEnv()
  const mongoose = require('mongoose')
  const app = require('../../server')
  // Load every model now: routes require some lazily, and a schema built after the
  // tests fake Date would see the fake class and reject `type: Date`.
  const modelsDir = path.join(__dirname, '../../models')
  for (const file of fs.readdirSync(modelsDir).filter((f) => f.endsWith('.js'))) {
    require(path.join(modelsDir, file))
  }
  // Some routes (chart_generator) call the site's own public API over HTTP at
  // processVars.protocol://processVars.host. Never let tests reach the real site:
  // point it at a closed local port unless a test serves the app (see serveSelf).
  const processVars = require('../../processVars')
  processVars.protocol = 'http'
  processVars.host = '127.0.0.1:9'
  await waitForConnection(mongoose)
  const db = mongoose.connection.db
  if (db.databaseName !== TEST_DB) throw new Error(`Refusing to run tests against ${db.databaseName}`)

  const fixtures = readFixtures()
  for (const { name } of await db.listCollections().toArray()) {
    if (!name.startsWith('system.')) await db.collection(name).deleteMany({})
  }
  for (const [name, docs] of Object.entries(fixtures)) {
    if (docs.length) await db.collection(name).insertMany(docs.map((d) => fromExtendedJson(d, mongoose.mongo.ObjectId)))
  }
  return { app, mongoose, fixtures, now: fixtureNow(fixtures) }
}

/**
 * Create a user and a logged-in session for it; returns the Cookie header value.
 *
 * @param {object} mongoose the app's mongoose instance
 * @param {{ access?: string, id?: string, username?: string }} [user]
 */
async function loginAs(mongoose, user = {}) {
  const signature = require('cookie-signature')
  const db = mongoose.connection.db
  const doc = {
    _id: new mongoose.mongo.ObjectId(),
    id: user.id || String(100000000000000000n + BigInt(Math.floor(Math.random() * 1e9))),
    username: user.username || 'TestCmdr',
    discriminator: '0001',
    avatar: null,
    access: user.access || 'NORMAL',
    factions: [],
    systems: [],
    stations: []
  }
  // reuse: a second session (another device) for a user already inserted with that id
  if (!user.reuse) await db.collection('ebgsusers').insertOne(doc)
  const sid = crypto.randomBytes(24).toString('hex')
  const expires = new Date(Date.now() + 24 * 60 * 60 * 1000)
  await db.collection('sessions').insertOne({
    _id: sid,
    expires,
    session: JSON.stringify({
      cookie: { originalMaxAge: 86400000, expires: expires.toISOString(), httpOnly: true, path: '/' },
      passport: { user: doc.id }
    })
  })
  return { cookie: `EliteBGS=${encodeURIComponent('s:' + signature.sign(sid, process.env.SESSION_SECRET))}`, user: doc }
}

/**
 * Serve the app on a random local port and point its self-calls at it.
 *
 * @returns {Promise<import('http').Server>}
 */
async function serveSelf(app) {
  const server = require('http').createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const processVars = require('../../processVars')
  processVars.host = `127.0.0.1:${server.address().port}`
  return server
}

async function stopApp(mongoose) {
  await mongoose.connection.close()
}

module.exports = { startApp, stopApp, loginAs, serveSelf }
