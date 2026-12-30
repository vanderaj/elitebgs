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

// Outfitting (EDDN outfitting/2 and /3) and shipyards (shipyard/2): the latest modules and
// ships each known station sells replace the ones before, with a snapshot of its owner and
// system; older, unknown-station, carrier and Legacy messages are turned away, merc-coin
// modules don't count, and rows not reported for 30 days are deleted.

import path from 'node:path'

import { sql, type Kysely } from 'kysely'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { databaseSettings, postgresEnv, type Database } from '@elitebgs/db'
import { freshSchema, loadRows, readFixtureRows } from '@elitebgs/db/testing'
import { loadEnv } from '@elitebgs/service/env'

import type * as DbModule from '../src/db.ts'
import type * as JournalModule from '../src/journal/index.ts'
import type * as OutfittingDataModule from '../src/data/outfitting.ts'

const TEST_SCHEMA = 'test_eddn_listener'
const root = path.join(import.meta.dirname, '..', '..')
const fixtures = readFixtureRows(path.join(root, 'test', 'fixtures', 'db'))

const SEEN = new Date('2026-12-19T21:00:00Z')
const DAY = 24 * 60 * 60 * 1000
const HEADER = {
  softwareName: 'E:D Market Connector [Windows]',
  softwareVersion: '6.1.2',
  gameversion: 'CAPI-Live-shipyard',
}

let dbModule: typeof DbModule
let journalModule: typeof JournalModule
let outfittingData: (typeof OutfittingDataModule)['outfittingData']
let db: Kysely<Database>
let closeSetup: () => Promise<void>
let journal: JournalModule.Journal
let now = SEEN.getTime()

// A station of the fixtures with an owner present in its system, and that owner's states
let station: { market_id: string; name: string; system: string; owner: string }
let activeStates: unknown

beforeAll(async () => {
  loadEnv(path.join(import.meta.dirname, '..'))
  process.env.POSTGRES_SCHEMA = TEST_SCHEMA
  process.env.BUGSNAG_ENABLED = 'false'
  const env = z.object(postgresEnv).parse(process.env)
  const setup = await freshSchema({ ...databaseSettings(env, 'elitebgs-listener-test'), schema: TEST_SCHEMA })
  db = setup.db
  closeSetup = setup.close
  await loadRows(setup, fixtures)

  dbModule = await import('../src/db.ts')
  await dbModule.checkDatabase()
  journalModule = await import('../src/journal/index.ts')
  outfittingData = (await import('../src/data/outfitting.ts')).outfittingData
  outfittingData.forgetSymbols()
  journal = new journalModule.Journal({ now: () => now })

  const row = await db
    .selectFrom('stations as st')
    .innerJoin('faction_presence as fp', (join) =>
      join.onRef('fp.system_id', '=', 'st.system_id').onRef('fp.faction_id', '=', 'st.controlling_minor_faction_id'),
    )
    .innerJoin('systems as sy', 'sy._id', 'st.system_id')
    .select([
      'st.market_id',
      'st.name',
      'sy.name as system',
      'st.controlling_minor_faction_id as owner',
      'fp.active_states',
    ])
    .where(sql`jsonb_array_length(fp.active_states)`, '>', 0)
    .orderBy('st._id')
    .executeTakeFirstOrThrow()
  station = { market_id: row.market_id, name: row.name, system: row.system, owner: row.owner ?? '' }
  activeStates = row.active_states
})

afterAll(async () => {
  await dbModule.closeDb()
  await closeSetup()
})

beforeEach(async () => {
  now = SEEN.getTime()
  await db.deleteFrom('outfitting').execute()
  await db.deleteFrom('shipyards').execute()
})

function outfitting(timestamp: Date, modules: unknown[], extra: Record<string, unknown> = {}) {
  return {
    systemName: station.system,
    stationName: station.name,
    marketId: Number(station.market_id),
    timestamp: timestamp.toISOString(),
    modules,
    ...extra,
  }
}

function shipyard(timestamp: Date, ships: unknown[], extra: Record<string, unknown> = {}) {
  return {
    systemName: station.system,
    stationName: station.name,
    marketId: Number(station.market_id),
    timestamp: timestamp.toISOString(),
    ships,
    ...extra,
  }
}

/** The symbols of what the station sells, sorted, and its stored row. */
async function storedModules() {
  const row = await db
    .selectFrom('outfitting')
    .selectAll()
    .where('market_id', '=', station.market_id)
    .executeTakeFirst()
  if (!row) return { row, symbols: [] }
  const symbols = await db
    .selectFrom('modules')
    .select('symbol')
    .where('id', 'in', row.module_ids.length ? row.module_ids : [-1])
    .orderBy('symbol')
    .execute()
  return { row, symbols: symbols.map((s) => s.symbol) }
}

async function storedShips() {
  const row = await db.selectFrom('shipyards').selectAll().where('market_id', '=', station.market_id).executeTakeFirst()
  if (!row) return { row, symbols: [] }
  const symbols = await db
    .selectFrom('ships')
    .select('symbol')
    .where('id', 'in', row.ship_ids.length ? row.ship_ids : [-1])
    .orderBy('symbol')
    .execute()
  return { row, symbols: symbols.map((s) => s.symbol) }
}

function rejected(reason: string): number {
  return journalModule.rejections[reason] ?? 0
}

describe('outfitting messages', () => {
  it('stores the modules a known station sells, in lower case, with its owner’s states', async () => {
    await journal.trackOutfitting(
      outfitting(SEEN, ['Hpt_PulseLaser_Fixed_Small', 'Int_Engine_Size3_Class5_Fast', 'SideWinder_Armour_Grade1']),
      HEADER,
    )
    const { row, symbols } = await storedModules()
    expect(symbols).toEqual(['hpt_pulselaser_fixed_small', 'int_engine_size3_class5_fast', 'sidewinder_armour_grade1'])
    expect(row).toMatchObject({
      updated_at: SEEN,
      controlling_minor_faction_id: station.owner,
      owner_active_states: activeStates,
    })
    const named = await db
      .selectFrom('modules')
      .select(['name', 'size', 'rating'])
      .where('symbol', '=', 'int_engine_size3_class5_fast')
      .executeTakeFirstOrThrow()
    expect(named).toEqual({ name: 'Enhanced Performance Thrusters', size: 3, rating: 'A' })
  })

  it('reads outfitting/3, leaving out modules sold only for merc coins', async () => {
    await journal.trackOutfitting(
      outfitting(SEEN, [
        { id: 128049439, Name: 'hpt_cannon_fixed_medium', BuyPrice: 164220, BuyMercCoinsPrice: 0 },
        { id: 129044375, Name: 'hpt_railgun_fixed_medium', BuyPrice: 0, BuyMercCoinsPrice: 950 },
      ]),
      { ...HEADER, softwareName: 'EDDI', softwareVersion: '5.0.5', gameversion: '4.5.0.2' },
    )
    expect((await storedModules()).symbols).toEqual(['hpt_cannon_fixed_medium'])
  })

  it('leaves out what isn’t a module, and adds an unknown module without a name', async () => {
    await journal.trackOutfitting(
      outfitting(SEEN, ['Hpt_NewWeapon_Fixed_Small', 'Decal_Combat_Elite', '<b>hpt_x</b>']),
      HEADER,
    )
    expect((await storedModules()).symbols).toEqual(['hpt_newweapon_fixed_small'])
    const added = await db
      .selectFrom('modules')
      .select(['name', 'category'])
      .where('symbol', '=', 'hpt_newweapon_fixed_small')
      .executeTakeFirstOrThrow()
    expect(added).toEqual({ name: null, category: null })
  })

  it('adds at most 10 unknown modules from one message', async () => {
    const modules = Array.from({ length: 12 }, (_, i) => `Int_Unknown${String(i)}_Size1_Class1`)
    await journal.trackOutfitting(outfitting(SEEN, modules), HEADER)
    expect((await storedModules()).symbols).toHaveLength(10)
  })

  it('replaces the modules with a newer message, and ignores an older one', async () => {
    await journal.trackOutfitting(outfitting(SEEN, ['Hpt_PulseLaser_Fixed_Small']), HEADER)
    const later = new Date(SEEN.getTime() + 60_000)
    await journal.trackOutfitting(outfitting(later, ['Hpt_BeamLaser_Fixed_Small']), HEADER)
    expect((await storedModules()).symbols).toEqual(['hpt_beamlaser_fixed_small'])
    const before = rejected('outfitting-not-newer')
    await journal.trackOutfitting(outfitting(SEEN, ['Hpt_PulseLaser_Fixed_Small']), HEADER)
    expect(rejected('outfitting-not-newer')).toBe(before + 1)
    expect((await storedModules()).symbols).toEqual(['hpt_beamlaser_fixed_small'])
  })

  it.each([
    [
      'legacy-game-version',
      () => outfitting(SEEN, ['Hpt_PulseLaser_Fixed_Small']),
      { ...HEADER, gameversion: 'CAPI-Legacy-shipyard' },
    ],
    ['invalid-message', () => ({ ...outfitting(SEEN, []), modules: 'x' }), HEADER],
    ['invalid-message', () => outfitting(SEEN, [{ id: 1, Name: 'hpt_x', BuyPrice: -1, BuyMercCoinsPrice: 0 }]), HEADER],
  ])('turns away %s', async (reason, message, header) => {
    const before = rejected(reason)
    await journal.trackOutfitting(message(), header)
    expect(rejected(reason)).toBe(before + 1)
    expect((await storedModules()).row).toBeUndefined()
  })

  it.each([
    ['outfitting-station-unknown', 'Somewhere New'],
    ['fleet-carrier', 'T5G-70Z'],
    ['construction-site', 'Orbital Construction Site: Kraumes Progress'],
  ])('turns away a station it doesn’t know as %s', async (reason, stationName) => {
    const before = rejected(reason)
    await journal.trackOutfitting(
      { ...outfitting(SEEN, ['Hpt_PulseLaser_Fixed_Small']), marketId: 3700000003, stationName },
      HEADER,
    )
    expect(rejected(reason)).toBe(before + 1)
  })

  it('turns away outfitting older than 30 days', async () => {
    const before = rejected('outfitting-too-old')
    now = SEEN.getTime() + 31 * DAY
    await journal.trackOutfitting(outfitting(SEEN, ['Hpt_PulseLaser_Fixed_Small']), HEADER)
    expect(rejected('outfitting-too-old')).toBe(before + 1)
  })
})

describe('shipyard messages', () => {
  it('stores the ships a known station sells, in lower case, and replaces them with a newer message', async () => {
    await journal.trackShipyard(shipyard(SEEN, ['SideWinder', 'cobramkiii', 'Anaconda']), HEADER)
    expect((await storedShips()).symbols).toEqual(['anaconda', 'cobramkiii', 'sidewinder'])
    await journal.trackShipyard(shipyard(new Date(SEEN.getTime() + 60_000), ['Type9']), HEADER)
    const { row, symbols } = await storedShips()
    expect(symbols).toEqual(['type9'])
    expect(row?.controlling_minor_faction_id).toBe(station.owner)
    const named = await db.selectFrom('ships').select('name').where('symbol', '=', 'type9').executeTakeFirstOrThrow()
    expect(named.name).toBe('Type-9 Heavy')
  })

  it('turns away a shipyard of a station it doesn’t know, or one older than 30 days', async () => {
    const unknown = rejected('shipyard-station-unknown')
    await journal.trackShipyard({ ...shipyard(SEEN, ['Eagle']), marketId: 3700000004, stationName: 'Nowhere' }, HEADER)
    expect(rejected('shipyard-station-unknown')).toBe(unknown + 1)
    const old = rejected('shipyard-too-old')
    now = SEEN.getTime() + 31 * DAY
    await journal.trackShipyard(shipyard(SEEN, ['Eagle']), HEADER)
    expect(rejected('shipyard-too-old')).toBe(old + 1)
    expect((await storedShips()).row).toBeUndefined()
  })
})

describe('deleting old outfitting and shipyards', () => {
  it('deletes both not reported for 30 days', async () => {
    await journal.trackOutfitting(outfitting(SEEN, ['Hpt_PulseLaser_Fixed_Small']), HEADER)
    await journal.trackShipyard(shipyard(SEEN, ['Eagle']), HEADER)
    now = SEEN.getTime() + 29 * DAY
    expect(await journal.deleteOldOutfitting()).toBe(0)
    now = SEEN.getTime() + 31 * DAY
    expect(await journal.deleteOldOutfitting()).toBe(2)
    expect((await storedModules()).row).toBeUndefined()
    expect((await storedShips()).row).toBeUndefined()
  })

  it('deletes in batches until none are left', async () => {
    await journal.trackOutfitting(outfitting(SEEN, ['Hpt_PulseLaser_Fixed_Small']), HEADER)
    now = SEEN.getTime() + 31 * DAY
    expect(await outfittingData.deleteBefore('outfitting', new Date(now), 1)).toBe(1)
    expect(await outfittingData.deleteBefore('outfitting', new Date(now), 1)).toBe(0)
  })
})
