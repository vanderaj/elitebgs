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

// Build the test fixtures from a real EDDN capture (see tools/eddn-capture).
//
//   node tools/fixtures/build.js --capture <file.ndjson.gz> [--systems 40] [--ticks 30]
//
// 1. Selects a small, representative slice of the capture: the most-visited systems
//    (so history has more than one entry), some single-visit ones, and docked
//    messages for stations in those systems. uploaderID is removed.
//    -> test/fixtures/eddn/bgs-sample.ndjson
// 2. Replays that slice through the real eddn_listener code into the throwaway schema
//    fixtures (dropped and recreated), plus recent ticks from tick.edcd.io.
// 3. Exports the resulting tables as JSON.
//    -> test/fixtures/db/<table>.json
//
// Uses POSTGRES_URL/POSTGRES_USER/POSTGRES_PASSWORD from the environment or .env, with the
// schema set to fixtures: the database's own tables are not touched.
//
// The rebuilt fixtures get new record ids, so the backend's API snapshots change with them
// (npx vitest run -u in backend/, after checking the differences are only ids and data).

const fs = require('fs')
const path = require('path')
const zlib = require('zlib')
const readline = require('readline')
const { parseArgs } = require('util')
const { pathToFileURL } = require('url')

const root = path.join(__dirname, '..', '..')
const listenerDir = path.join(root, 'eddn_listener')

const FIXTURE_SCHEMA = 'fixtures'
const JOURNAL_SCHEMA = 'https://eddn.edcd.io/schemas/journal/1'
const JUMP_EVENTS = new Set(['FSDJump', 'Location', 'CarrierJump'])

const { values: args } = parseArgs({
  options: {
    capture: { type: 'string' },
    systems: { type: 'string', default: '40' },
    ticks: { type: 'string', default: '30' },
  },
})
if (!args.capture) {
  console.error('Usage: node tools/fixtures/build.js --capture <file.ndjson.gz>')
  process.exit(2)
}

async function readCapture(file) {
  const messages = []
  const input = fs.createReadStream(file).pipe(zlib.createGunzip())
  for await (const line of readline.createInterface({ input })) {
    if (!line.trim()) continue
    const msg = JSON.parse(line)
    if (msg.$schemaRef === JOURNAL_SCHEMA) messages.push(msg)
  }
  return messages
}

function selectSlice(messages, systemCount) {
  const visits = new Map()
  for (const m of messages) {
    if (JUMP_EVENTS.has(m.message.event) && m.message.Factions?.length) {
      const key = m.message.SystemAddress
      visits.set(key, (visits.get(key) ?? 0) + 1)
    }
  }
  const ranked = [...visits.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])
  const busy = ranked.slice(0, Math.ceil(systemCount * 0.75)).map(([k]) => k)
  const singles = ranked
    .filter(([, n]) => n === 1)
    .slice(0, Math.floor(systemCount * 0.25))
    .map(([k]) => k)
  const chosen = new Set([...busy, ...singles])
  return messages
    .filter((m) => chosen.has(m.message.SystemAddress))
    .map((m) => {
      const header = { ...m.header }
      delete header.uploaderID
      return { ...m, header }
    })
    .sort((a, b) => a.header.gatewayTimestamp.localeCompare(b.header.gatewayTimestamp))
}

async function main() {
  const capture = await readCapture(args.capture)
  const slice = selectSlice(capture, Number(args.systems))
  const sampleFile = path.join(root, 'test', 'fixtures', 'eddn', 'bgs-sample.ndjson')
  fs.mkdirSync(path.dirname(sampleFile), { recursive: true })
  fs.writeFileSync(sampleFile, slice.map((m) => JSON.stringify(m)).join('\n') + '\n')
  console.log(`Selected ${slice.length} of ${capture.length} journal messages -> ${path.relative(root, sampleFile)}`)

  // Point the listener at the fixture schema before any of its modules load config.
  // @elitebgs/service is TypeScript run directly by Node (an ES module): load it with import()
  const { loadEnv } = await import('@elitebgs/service/env')
  loadEnv(listenerDir)
  process.env.POSTGRES_SCHEMA = FIXTURE_SCHEMA
  process.env.BUGSNAG_ENABLED = 'false'

  // @elitebgs/db and the listener are TypeScript run directly by Node (ES modules): load
  // them with import()
  const { databaseSettings, postgresEnv } = await import('@elitebgs/db')
  const { dumpRows, freshSchema, writeFixtureRows } = await import('@elitebgs/db/testing')
  const { z } = await import('zod')
  const env = z.object(postgresEnv).parse(process.env)
  const setup = await freshSchema({ ...databaseSettings(env, 'elitebgs-fixtures'), schema: FIXTURE_SCHEMA })
  // Migration 0002 seeds the configs row; accept every tool at any version
  await setup.db
    .updateTable('configs')
    .set({ version_software: '[]', whitelisted_software: ['.*'] })
    .execute()

  const listener = (file) => import(pathToFileURL(path.join(listenerDir, 'src', file)).href)
  const { connectDb, closeDb } = await listener('db.ts')
  if (!(await connectDb())) throw new Error('Could not use the fixtures schema')

  const { Journal } = await listener('journal/index.ts')
  // The same clock as eddn_listener/test/replay.test.ts: one hour after the newest message
  const newest = Math.max(...slice.map((m) => Date.parse(m.message.timestamp)))
  const journal = new Journal({ now: () => newest + 60 * 60 * 1000 })

  for (const m of slice) {
    await journal.trackSystem(m.message, m.header)
  }

  const response = await fetch('https://tick.edcd.io/api/ticks')
  const allTicks = await response.json()
  // updated_at is the tick time, as when the fixtures were first made: the tests take the
  // newest updated_at in the fixtures as the time they run at
  const ticks = allTicks
    .slice(-Number(args.ticks))
    .map((t) => ({ time: new Date(t.TIME), updated_at: new Date(t.TIME) }))
  await setup.db.insertInto('ticks').values(ticks).execute()

  const outDir = path.join(root, 'test', 'fixtures', 'db')
  fs.rmSync(outDir, { recursive: true, force: true })
  const counts = writeFixtureRows(outDir, await dumpRows(setup.pool))
  for (const [table, count] of Object.entries(counts)) console.log(`  ${table}: ${count}`)

  await closeDb()
  await setup.close()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
