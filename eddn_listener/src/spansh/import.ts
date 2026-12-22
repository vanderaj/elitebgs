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
//   node src/spansh/import.ts --file galaxy_populated.json.gz [--shard 0/4] [--concurrency 4]
//                             [--limit N] [--dry-run] [--powerplay-only]
//
// --powerplay-only sets only the PowerPlay columns of systems already in the database, where
// the dump's PowerPlay values are newer: a quick top-up that leaves everything else alone.

import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'
import { createGunzip } from 'node:zlib'

import type * as JournalModule from '../journal/index.ts'
import type * as SystemsModule from '../journal/systems.ts'
import type { ListenerData } from '../data/listener.ts'
import {
  parseLine,
  powerplayFields,
  powerplayTime,
  toDockMessages,
  toJumpMessage,
  type SpanshRecord,
} from './convert.ts'

const { values: args } = parseArgs({
  options: {
    file: { type: 'string' },
    limit: { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
    'powerplay-only': { type: 'boolean', default: false },
    concurrency: { type: 'string', default: '4' },
    shard: { type: 'string', default: '0/1' },
    'report-every': { type: 'string', default: '30' },
  },
})
if (!args.file) {
  console.error('Usage: node src/spansh/import.ts --file <galaxy_populated.json.gz> [--limit N] [--dry-run]')
  process.exit(2)
}
const file = args.file
const limit = args.limit ? Number(args.limit) : Infinity
const dryRun = args['dry-run']
const powerplayOnly = args['powerplay-only']
const concurrency = Math.max(1, Number(args.concurrency))
const [shard = Number.NaN, shards = Number.NaN] = args.shard.split('/').map(Number)
if (!(shards >= 1 && shard >= 0 && shard < shards)) {
  console.error('--shard must be k/N with 0 <= k < N')
  process.exit(2)
}

const counts = {
  systems: 0,
  systemsImported: 0,
  systemsNewerInDb: 0,
  stationsImported: 0,
  stationsNewerInDb: 0,
  badLines: 0,
  powerplayUpdated: 0,
  powerplayNewerInDbOrUnknown: 0,
}
const skippedSystems: Record<string, number> = {}
const skippedStations: Record<string, number> = {}
const unknown: Record<string, number> = {}
function add(target: Record<string, number>, key: string, n = 1): void {
  target[key] = (target[key] ?? 0) + n
}

/** The listener's modules, loaded only for a real import: they read the configuration. */
interface Listener {
  journalModule: typeof JournalModule
  journal: JournalModule.Journal
  data: ListenerData
  powerplayOf: typeof SystemsModule.powerplayOf
  closeDb: () => Promise<void>
}

function report(listener: Listener | null, started: number, final = false): void {
  const seconds = (Date.now() - started) / 1000
  const rate = (counts.systems / seconds).toFixed(1)
  console.log(
    `${shards > 1 ? `[shard ${String(shard)}/${String(shards)}] ` : ''}${final ? 'Done' : 'Progress'} after ${String(Math.round(seconds))} s (${rate} systems/s):`,
    JSON.stringify(counts),
  )
  if (final || Object.keys(skippedSystems).length) console.log('  systems skipped:', JSON.stringify(skippedSystems))
  if (final) console.log('  stations skipped:', JSON.stringify(skippedStations))
  if (listener) {
    console.log('  listener rejections:', JSON.stringify(listener.journalModule.rejections))
    console.log('  listener errors:', listener.journalModule.failures.count)
  }
  const top = Object.entries(unknown).sort((a, b) => b[1] - a[1])
  if (top.length) console.log('  unmapped values:', JSON.stringify(Object.fromEntries(top.slice(0, final ? 100 : 10))))
}

async function loadListener(): Promise<Listener> {
  const db = await import('../db.ts')
  await db.checkDatabase()
  const journalModule = await import('../journal/index.ts')
  const { listenerData } = await import('../data/listener.ts')
  const { powerplayOf } = await import('../journal/systems.ts')
  return {
    powerplayOf,
    journalModule,
    journal: new journalModule.Journal({ source: 'Spansh', trustedSource: true }),
    data: listenerData,
    closeDb: db.closeDb,
  }
}

/** Set only the record's PowerPlay values (--powerplay-only), unless the database's are newer. */
async function importPowerplay(listener: Listener | null, record: SpanshRecord): Promise<void> {
  const time = powerplayTime(record)
  if (!time) {
    add(skippedSystems, 'no-timestamp')
    return
  }
  if (!listener) return
  const values = listener.powerplayOf(powerplayFields(record), new Date(time))
  if (await listener.data.fillPowerplay(String(record.id64), values)) counts.powerplayUpdated++
  else counts.powerplayNewerInDbOrUnknown++
}

/** Import one system record: the system first, then its stations. */
async function importRecord(listener: Listener | null, record: SpanshRecord): Promise<void> {
  if (powerplayOnly) {
    await importPowerplay(listener, record)
    return
  }
  const jump = toJumpMessage(record, unknown)
  if ('skip' in jump) {
    add(skippedSystems, jump.skip)
  } else if (listener) {
    // Newer data wins: leave systems the database has a newer copy of alone
    const updatedAt = await listener.data.systemUpdatedAt(String(record.id64))
    if (updatedAt && updatedAt >= new Date(jump.message.timestamp)) {
      counts.systemsNewerInDb++
    } else {
      await listener.journal.trackSystem(jump.message, jump.header)
      counts.systemsImported++
    }
  }

  const { messages, skipped } = toDockMessages(record, unknown)
  for (const [reason, n] of Object.entries(skipped)) add(skippedStations, reason, n)
  if (!listener) {
    counts.stationsImported += messages.length
    return
  }
  for (const dock of messages) {
    const updatedAt = await listener.data.stationUpdatedAt(String(dock.message.MarketID))
    if (updatedAt && updatedAt >= new Date(dock.message.timestamp)) {
      counts.stationsNewerInDb++
    } else {
      await listener.journal.trackSystem(dock.message, dock.header)
      counts.stationsImported++
    }
  }
}

async function main(): Promise<void> {
  const listener = dryRun ? null : await loadListener()
  const started = Date.now()
  const timer = setInterval(
    () => {
      report(listener, started)
    },
    Number(args['report-every']) * 1000,
  )
  const lines = createInterface({ input: createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity })

  const inFlight = new Set<Promise<void>>()
  let index = -1
  for await (const line of lines) {
    // Every record line starts with '{'; skip other shards' records without parsing them
    if (line.trimStart().startsWith('{') && ++index % shards !== shard) continue
    let record: SpanshRecord | null
    try {
      record = parseLine(line)
    } catch {
      counts.badLines++
      continue
    }
    if (!record) continue
    counts.systems++
    const task: Promise<void> = importRecord(listener, record).finally(() => inFlight.delete(task))
    inFlight.add(task)
    if (inFlight.size >= concurrency) await Promise.race(inFlight)
    if (counts.systems >= limit) break
  }
  await Promise.all(inFlight)
  lines.close()
  clearInterval(timer)
  report(listener, started, true)
  if (listener) await listener.closeDb()
  // Imported counts include messages the listener then rejected (see its rejections)
  process.exit(listener && listener.journalModule.failures.count > 0 ? 1 : 0)
}

main().catch((err: unknown) => {
  console.error(err)
  process.exit(1)
})
