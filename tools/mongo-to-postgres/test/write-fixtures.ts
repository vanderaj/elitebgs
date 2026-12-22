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

// npm run fixtures -w tools/mongo-to-postgres
//
// Writes test/fixtures/db/<table>.json, the rows every package's tests load, by copying the
// old MongoDB fixtures (test/fixtures/mongo) with the migration tool. The copy keeps every
// record id, so API responses keep theirs. (tools/fixtures/build.js rebuilds the fixtures
// from a fresh EDDN sample instead, through the listener.)

import { readFixtureRows, writeFixtureRows } from '@elitebgs/db/testing'

import { copyFixtures, tableFixturesDir } from './helpers.ts'

const { rows, report } = await copyFixtures()
// MongoDB never stored PowerPlay: keep the systems' PowerPlay columns the listener's replay put
// in the fixtures (eddn_listener/test/replay.test.ts checks them)
const current = new Map(readFixtureRows(tableFixturesDir).systems.map((s) => [s._id, s]))
rows.systems = rows.systems.map((system) => {
  const kept = current.get(system._id)
  if (!kept) return system
  const powerplay = Object.entries(kept).filter(([key]) => key.includes('power'))
  return { ...system, ...Object.fromEntries(powerplay) }
})
for (const [table, count] of Object.entries(writeFixtureRows(tableFixturesDir, rows))) {
  console.log(`${table}: ${String(count)} rows`)
}
console.log(JSON.stringify(report, null, 2))
