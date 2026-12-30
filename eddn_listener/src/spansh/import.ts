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
//                             [--limit N] [--dry-run] [--powerplay-only] [--markets-only]
//
// Each imported station's market, outfitting and shipyard go through the listener as EDDN's
// commodity/3, outfitting/2 and shipyard/2 messages would, after the station itself: only
// those reported in the last 30 days are kept, and newer ones in the database win.
// --markets-only imports just those, for stations already in the database.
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
  toStockMessages,
  type SpanshRecord,
} from './convert.ts'

const { values: args } = parseArgs({
  options: {
    file: { type: 'string' },
    limit: { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
    'powerplay-only': { type: 'boolean', default: false },
    'markets-only': { type: 'boolean', default: false },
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
const marketsOnly = args['markets-only']
if (powerplayOnly && marketsOnly) {
  console.error('--powerplay-only and --markets-only cannot be used together')
  process.exit(2)
}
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
  marketsSent: 0,
  outfittingSent: 0,
  shipyardsSent: 0,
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
  /** commodity symbols by lower-case name */
  commodityNames: Map<string, string>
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
    const { marketStatus, outfittingStatus } = listener.journalModule
    console.log(
      '  stored:',
      JSON.stringify({
        markets: marketStatus.stored,
        outfitting: outfittingStatus.outfittingStored,
        shipyards: outfittingStatus.shipyardsStored,
      }),
    )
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
  const { marketData } = await import('../data/markets.ts')
  return {
    powerplayOf,
    commodityNames: await marketData.commoditySymbolsByName(),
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

/** Import one system record: the system first, then its stations, then their markets. */
async function importRecord(listener: Listener | null, record: SpanshRecord): Promise<void> {
  if (powerplayOnly) {
    await importPowerplay(listener, record)
    return
  }
  if (!marketsOnly) {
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
  }

  const { messages, skipped } = toDockMessages(record, unknown)
  if (!marketsOnly) {
    for (const [reason, n] of Object.entries(skipped)) add(skippedStations, reason, n)
    if (!listener) counts.stationsImported += messages.length
    else {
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
  }

  // Markets only of the stations imported (or, with --markets-only, those that would be)
  const marketIds = new Set(messages.map((dock) => dock.message.MarketID))
  // A dry run has no commodities table to name prohibited goods from, so it doesn't check them
  const stock = toStockMessages(record, marketIds, (name) =>
    listener ? listener.commodityNames.get(name.toLowerCase()) : name,
  )
  for (const [key, n] of Object.entries(stock.unknown)) add(unknown, key, n)
  counts.marketsSent += stock.markets.length
  counts.outfittingSent += stock.outfitting.length
  counts.shipyardsSent += stock.shipyards.length
  if (!listener) return
  for (const { message, header } of stock.markets) await listener.journal.trackMarket(message, header)
  for (const { message, header } of stock.outfitting) await listener.journal.trackOutfitting(message, header)
  for (const { message, header } of stock.shipyards) await listener.journal.trackShipyard(message, header)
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
