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

// Record a sample of the live EDDN feed (read-only; nothing is sent to EDDN).
//
//   node capture.js [--minutes 30] [--out capture.ndjson.gz] [--relay tcp://eddn.edcd.io:9500] [--all]
//
// By default only journal/1 messages for the events Elite BGS consumes are kept
// (FSDJump, Location, CarrierJump, Docked). --all keeps every schema.
// On exit it prints a summary of softwareName/softwareVersion and gameversion,
// used to set the minimum accepted software versions.

import { createWriteStream } from 'node:fs'
import { createGzip, inflateSync } from 'node:zlib'
import { parseArgs } from 'node:util'
import { Subscriber } from 'zeromq'

const { values: args } = parseArgs({
  options: {
    minutes: { type: 'string', default: '30' },
    out: { type: 'string', default: 'capture.ndjson.gz' },
    relay: { type: 'string', default: 'tcp://eddn.edcd.io:9500' },
    all: { type: 'boolean', default: false },
  },
})

const JOURNAL_SCHEMA = 'https://eddn.edcd.io/schemas/journal/1'
const BGS_EVENTS = new Set(['FSDJump', 'Location', 'CarrierJump', 'Docked'])
const MAX_FRAME_BYTES = 1024 * 1024

const gzip = createGzip()
gzip.pipe(createWriteStream(args.out, { mode: 0o644 }))

const software = new Map() // "name|version" -> { name, version, count, newest }
const gameVersions = new Map()
const events = new Map()
let received = 0
let kept = 0

function tally(map, key) {
  map.set(key, (map.get(key) ?? 0) + 1)
}

function summarise() {
  const rows = [...software.values()].sort((a, b) => a.name.localeCompare(b.name) || b.count - a.count)
  console.log(`\nReceived ${received} messages, kept ${kept} in ${args.out}\n`)
  console.log('Events kept:', Object.fromEntries(events))
  console.log('\nSoftware (name | version | messages):')
  for (const r of rows) console.log(`  ${r.name} | ${r.version} | ${r.count}`)
  console.log('\nGame versions (gameversion | messages):')
  for (const [v, n] of [...gameVersions].sort((a, b) => b[1] - a[1])) console.log(`  ${v || '(empty)'} | ${n}`)
}

const sock = new Subscriber({ maxMessageSize: MAX_FRAME_BYTES })
sock.connect(args.relay)
sock.subscribe('')
console.log(`Listening to ${args.relay} for ${args.minutes} minute(s)...`)

const stopAt = Date.now() + Number(args.minutes) * 60_000
const timer = setInterval(() => {
  if (Date.now() >= stopAt) sock.close()
}, 1000)

process.on('SIGINT', () => sock.close())

try {
  for await (const [frame] of sock) {
    received++
    let msg
    try {
      msg = JSON.parse(inflateSync(frame, { maxOutputLength: 10 * MAX_FRAME_BYTES }))
    } catch {
      continue
    }
    const isBgs = msg?.$schemaRef === JOURNAL_SCHEMA && BGS_EVENTS.has(msg?.message?.event)
    if (!args.all && !isBgs) continue
    kept++
    const h = msg.header ?? {}
    const key = `${h.softwareName}|${h.softwareVersion}`
    const row = software.get(key) ?? { name: String(h.softwareName), version: String(h.softwareVersion), count: 0 }
    row.count++
    software.set(key, row)
    tally(gameVersions, String(h.gameversion ?? ''))
    tally(events, String(msg.message?.event ?? msg.$schemaRef))
    gzip.write(JSON.stringify(msg) + '\n')
  }
} catch (err) {
  if (err.code !== 'EAGAIN' && !sock.closed) throw err
} finally {
  clearInterval(timer)
  gzip.end()
  summarise()
}
