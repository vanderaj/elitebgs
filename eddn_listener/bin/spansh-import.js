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

// Seed or top up the database from a Spansh galaxy dump (galaxy_populated.json.gz from
// https://spansh.co.uk/dumps). Each system and station goes through the listener's own
// code, so it is stored exactly as EDDN data is, with history marked updated_by "Spansh".
// Data the database already has a newer copy of is left alone.
//
// The work is CPU-bound, so run several processes, each with its own --shard k/N (every
// Nth system); --concurrency overlaps database waits within one process. The unique
// indexes on names, addresses and market ids keep concurrent writers from creating
// duplicates.
//
//   node bin/spansh-import.js --file galaxy_populated.json.gz [--shard 0/4] [--concurrency 4]
//                             [--limit N] [--dry-run]

const fs = require('node:fs')
const zlib = require('node:zlib')
const readline = require('node:readline')
const { parseArgs } = require('node:util')

const { values: args } = parseArgs({
  options: {
    file: { type: 'string' },
    limit: { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
    concurrency: { type: 'string', default: '4' },
    shard: { type: 'string', default: '0/1' },
    'report-every': { type: 'string', default: '30' },
  },
})
if (!args.file) {
  console.error('Usage: node bin/spansh-import.js --file <galaxy_populated.json.gz> [--limit N] [--dry-run]')
  process.exit(2)
}
const limit = args.limit ? Number(args.limit) : Infinity
const dryRun = args['dry-run']
const concurrency = Math.max(1, Number(args.concurrency))
const [shard, shards] = args.shard.split('/').map(Number)
if (!(shards >= 1 && shard >= 0 && shard < shards)) {
  console.error('--shard must be k/N with 0 <= k < N')
  process.exit(2)
}

const { toJumpMessage, toDockMessages, parseLine } = require('../spansh/convert')

const counts = {
  systems: 0,
  systemsImported: 0,
  systemsNewerInDb: 0,
  stationsImported: 0,
  stationsNewerInDb: 0,
  badLines: 0,
}
const skippedSystems = {}
const skippedStations = {}
const unknown = {}
const add = (target, key, n = 1) => (target[key] = (target[key] ?? 0) + n)

function report(journalModule, started, final = false) {
  const seconds = (Date.now() - started) / 1000
  const rate = (counts.systems / seconds).toFixed(1)
  console.log(
    `${shards > 1 ? `[shard ${shard}/${shards}] ` : ''}${final ? 'Done' : 'Progress'} after ${Math.round(seconds)} s (${rate} systems/s):`,
    JSON.stringify(counts),
  )
  if (final || Object.keys(skippedSystems).length) console.log('  systems skipped:', JSON.stringify(skippedSystems))
  if (final) console.log('  stations skipped:', JSON.stringify(skippedStations))
  if (journalModule) {
    console.log('  listener rejections:', JSON.stringify(journalModule.rejections))
    console.log('  listener errors:', journalModule.failures.count)
  }
  const top = Object.entries(unknown).sort((a, b) => b[1] - a[1])
  if (top.length) console.log('  unmapped values:', JSON.stringify(Object.fromEntries(top.slice(0, final ? 100 : 10))))
}

async function main() {
  let journal
  let journalModule
  let systemModel
  let stationModel
  if (!dryRun) {
    const mongoose = require('mongoose')
    require('../db')
    await new Promise((resolve, reject) => {
      if (mongoose.connection.readyState === 1) return resolve()
      mongoose.connection.once('connected', resolve)
      mongoose.connection.once('error', reject)
    })
    journalModule = require('../schemas/journalv5')
    journal = new journalModule()
    journal.source = 'Spansh'
    journal.trustedSource = true
    systemModel = require('../models/ebgs_systems_v5')
    stationModel = require('../models/ebgs_stations_v5')
  }

  const started = Date.now()
  const timer = setInterval(() => report(journalModule, started), Number(args['report-every']) * 1000)
  const lines = readline.createInterface({
    input: fs.createReadStream(args.file).pipe(zlib.createGunzip()),
    crlfDelay: Infinity,
  })

  /** Import one system record: the system first, then its stations. */
  async function importRecord(record) {
    const jump = toJumpMessage(record, unknown)
    if (jump.skip) {
      add(skippedSystems, jump.skip)
    } else if (!dryRun) {
      // Newer data wins: leave systems the database has a newer copy of alone
      const existing = await systemModel.findOne({ system_address: String(record.id64) }, { updated_at: 1 }).lean()
      if (existing?.updated_at && existing.updated_at >= new Date(jump.message.timestamp)) {
        counts.systemsNewerInDb++
      } else {
        await journal.trackSystem(jump.message, jump.header)
        counts.systemsImported++
      }
    }

    const { messages, skipped } = toDockMessages(record, unknown)
    for (const [reason, n] of Object.entries(skipped)) add(skippedStations, reason, n)
    if (dryRun) {
      counts.stationsImported += messages.length
      return
    }
    for (const dock of messages) {
      const existing = await stationModel
        .findOne({ market_id: String(dock.message.MarketID) }, { updated_at: 1 })
        .lean()
      if (existing?.updated_at && existing.updated_at >= new Date(dock.message.timestamp)) {
        counts.stationsNewerInDb++
      } else {
        await journal.trackSystem(dock.message, dock.header)
        counts.stationsImported++
      }
    }
  }

  const inFlight = new Set()
  let index = -1
  for await (const line of lines) {
    // Every record line starts with '{'; skip other shards' records without parsing them
    if (line.trimStart().startsWith('{') && ++index % shards !== shard) continue
    let record
    try {
      record = parseLine(line)
    } catch {
      counts.badLines++
      continue
    }
    if (!record) continue
    counts.systems++
    const task = importRecord(record).finally(() => inFlight.delete(task))
    inFlight.add(task)
    if (inFlight.size >= concurrency) await Promise.race(inFlight)
    if (counts.systems >= limit) break
  }
  await Promise.all(inFlight)
  lines.close()
  clearInterval(timer)
  report(journalModule, started, true)
  if (!dryRun) await require('mongoose').connection.close()
  // Imported counts include messages the listener then rejected (see its rejections)
  process.exit(journalModule && journalModule.failures.count > 0 ? 1 : 0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
