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

// @elitebgs/db against a real PostgreSQL (its own schema, test_db): migrations, record ids,
// transactions, the settings and tick helpers, and the fixture load and dump the other
// packages' tests rely on.

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { loadEnv } from '@elitebgs/service/env'
import {
  assertMigrated,
  databaseSettings,
  getConfig,
  inTransaction,
  isObjectId,
  isRetryable,
  listTickTimes,
  listTicks,
  migrate,
  migrationNames,
  MIGRATIONS_DIR,
  normalizeId,
  openDatabase,
  pendingMigrations,
  postgresEnv,
  queryRunner,
  safeUrl,
  saveTicks,
  toId,
  type FactionId,
  type OpenDatabase,
} from '../src/index.ts'
import { dumpRows, emptyTables, freshSchema, loadRows } from '../src/testing.ts'

const TEST_SCHEMA = 'test_db'
let opened: OpenDatabase
let settings: ReturnType<typeof databaseSettings> & { schema: string }

beforeAll(async () => {
  loadEnv(path.join(import.meta.dirname, '..'))
  const env = z.object(postgresEnv).parse(process.env)
  settings = { ...databaseSettings(env, 'elitebgs-db-test'), schema: TEST_SCHEMA }
  opened = await freshSchema(settings)
})

afterAll(async () => {
  await opened.close()
})

describe('settings', () => {
  it('masks passwords in URLs for logs', () => {
    expect(safeUrl('postgres://app:s3cret@db:5432/elite_bgs')).toBe('postgres://app:***@db:5432/elite_bgs')
    expect(safeUrl('postgresql:///elite_bgs?host=/run/postgresql')).toBe('postgresql:///elite_bgs?host=/run/postgresql')
  })

  it('accepts only PostgreSQL URLs and plain schema names', () => {
    const schema = z.object(postgresEnv)
    expect(schema.safeParse({ POSTGRES_URL: 'mongodb://x/y' }).success).toBe(false)
    expect(schema.safeParse({ POSTGRES_URL: 'postgresql:///elite_bgs?host=/run/postgresql' }).success).toBe(true)
    expect(schema.safeParse({ POSTGRES_URL: 'postgres://x/y', POSTGRES_SCHEMA: 'a; drop' }).success).toBe(false)
    expect(() => openDatabase({ url: 'postgres://x/y', schema: 'Bad-Name', applicationName: 't' })).toThrow(
      /Invalid schema name/,
    )
  })

  it('uses the user and password given beside the URL', async () => {
    const wrong = openDatabase({ ...settings, password: 'not-the-password' })
    try {
      await expect(wrong.pool.query('SELECT 1')).rejects.toThrow(/password authentication failed/)
    } finally {
      await wrong.close()
    }
  })
})

describe('migrations', () => {
  it('apply once, in order, and are recorded', async () => {
    const names = await migrationNames()
    expect(names[0]).toBe('0001_initial.sql')
    const { rows } = await opened.pool.query<{ name: string }>('SELECT name FROM schema_migrations ORDER BY name')
    expect(rows.map((r) => r.name)).toEqual(names)
    expect(await migrate(opened.pool, { log: () => undefined })).toEqual([])
    expect(await pendingMigrations(opened.pool)).toEqual([])
    await assertMigrated(opened.pool)
  })

  it('name the pending ones, and roll back one that fails', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'elitebgs-migrations-'))
    for (const name of await migrationNames()) writeFileSync(path.join(dir, name), '-- applied already\n')
    writeFileSync(path.join(dir, '9998_good.sql'), 'CREATE TABLE migration_probe (x int);')
    writeFileSync(path.join(dir, '9999_bad.sql'), 'CREATE TABLE migration_probe_2 (x int); SELECT no_such_function();')
    await expect(assertMigrated(opened.pool, dir)).rejects.toThrow(/9998_good.sql, 9999_bad.sql pending/)
    await expect(migrate(opened.pool, { dir, log: () => undefined })).rejects.toThrow(/Migration 9999_bad.sql failed/)
    // The good one stays applied; the bad one left nothing behind and is still pending
    expect(await pendingMigrations(opened.pool, dir)).toEqual(['9999_bad.sql'])
    const { rows } = await opened.pool.query<{ found: string | null }>(
      `SELECT to_regclass('migration_probe_2')::text AS found`,
    )
    expect(rows[0]?.found).toBeNull()
    await opened.pool.query(`DROP TABLE migration_probe; DELETE FROM schema_migrations WHERE name = '9998_good.sql'`)
  })

  it('seed the settings row', async () => {
    const config = await getConfig(opened.db)
    expect(config.whitelisted_software).toEqual(['.*'])
    expect(config.time_offset).toBe('60000')
    expect(config.version_software.map((v) => v.name)).toContain('E:D Market Connector [Windows]')
    // There is only ever one
    await expect(opened.pool.query('INSERT INTO configs DEFAULT VALUES')).rejects.toThrow(/duplicate key/)
  })
})

describe('record ids', () => {
  it('are 24 hex characters that start with the creation time and sort in creation order', async () => {
    const before = Math.floor(Date.now() / 1000)
    const { rows } = await opened.pool.query<{ id: string }>('SELECT new_object_id() AS id FROM generate_series(1, 5)')
    const ids = rows.map((r) => r.id)
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{24}$/)
    expect([...ids].sort()).toEqual(ids)
    expect(new Set(ids).size).toBe(5)
    const seconds = parseInt(ids[0]?.slice(0, 8) ?? '', 16)
    expect(seconds).toBeGreaterThanOrEqual(before - 1)
    expect(seconds).toBeLessThanOrEqual(before + 60)
  })

  it('reject anything else, including upper case', async () => {
    for (const id of ['xyz', '6B26F2406A7C9C7DEA7BE56D', '6b26f2406a7c9c7dea7be56']) {
      await expect(opened.pool.query('SELECT $1::object_id', [id])).rejects.toThrow(/object_id/)
    }
    expect(isObjectId('6B26F2406A7C9C7DEA7BE56D')).toBe(true)
    expect(normalizeId('6B26F2406A7C9C7DEA7BE56D')).toBe('6b26f2406a7c9c7dea7be56d')
    expect(isObjectId('6b26f2406a7c9c7dea7be56')).toBe(false)
    // toId: the checked way from a request's string to a branded id
    expect(toId<FactionId>('6B26F2406A7C9C7DEA7BE56D')).toBe('6b26f2406a7c9c7dea7be56d')
    expect(toId<FactionId>('6b26f2406a7c9c7dea7be56')).toBeNull()
    expect(toId<FactionId>("6b26f2406a7c9c7dea7be56d' or 1=1")).toBeNull()
  })
})

describe('transactions', () => {
  const time = (n: number) => new Date(Date.UTC(2026, 0, 1, n))
  const tickCount = async () => (await listTickTimes(opened.db)).length

  it('commit together, or roll back together, joined by queryRunner', async () => {
    await emptyTables(opened.pool)
    await inTransaction(opened.db, async () => {
      await saveTicks(queryRunner(opened.db), [time(1)])
      await saveTicks(queryRunner(opened.db), [time(2)])
    })
    expect(await tickCount()).toBe(2)
    await expect(
      inTransaction(opened.db, async () => {
        await saveTicks(queryRunner(opened.db), [time(3)])
        // a nested call joins the open transaction rather than starting its own
        await inTransaction(opened.db, () => saveTicks(queryRunner(opened.db), [time(4)]))
        throw new Error('give up')
      }),
    ).rejects.toThrow('give up')
    expect(await tickCount()).toBe(2)
    // outside inTransaction, queryRunner is the database itself
    expect(queryRunner(opened.db)).toBe(opened.db)
  })

  it('are retried when they lose a race on a unique key, and only then', async () => {
    let attempts = 0
    const result = await inTransaction(opened.db, async () => {
      attempts++
      if (attempts === 1) {
        // the unique time index, as when two writers insert the same new key at once
        await queryRunner(opened.db)
          .insertInto('ticks')
          .values({ time: time(1) })
          .execute()
      }
      return 'done'
    })
    expect(result).toBe('done')
    expect(attempts).toBe(2)

    let failures = 0
    await expect(
      inTransaction(opened.db, () => {
        failures++
        return Promise.reject(new Error('not retryable'))
      }),
    ).rejects.toThrow('not retryable')
    expect(failures).toBe(1)
    expect(isRetryable({ code: '40P01' })).toBe(true)
    expect(isRetryable({ code: '23503' })).toBe(false)
  })
})

describe('ticks', () => {
  it('are stored once each, and listed by when they happened', async () => {
    await emptyTables(opened.pool)
    const times = [1, 3, 2].map((d) => new Date(Date.UTC(2026, 11, d, 17)))
    expect(await saveTicks(opened.db, times)).toBe(3)
    expect(await saveTicks(opened.db, times.slice(0, 1))).toBe(0)
    expect(await saveTicks(opened.db, [])).toBe(0)
    expect((await listTickTimes(opened.db)).map((t) => t.getUTCDate())).toEqual([1, 2, 3])
    expect((await listTicks(opened.db, null)).map((t) => t.time.getUTCDate())).toEqual([3])
    const window = { from: new Date(Date.UTC(2026, 11, 1)), to: new Date(Date.UTC(2026, 11, 2, 23)) }
    expect((await listTicks(opened.db, window)).map((t) => t.time.getUTCDate())).toEqual([2, 1])
  })
})

describe('fixture rows', () => {
  it('load and dump unchanged, and new presences go after loaded ones', async () => {
    await emptyTables(opened.pool)
    const system = { _id: '6b26f2406a7c9c7dea7be560', name: 'Sol', name_lower: 'sol', system_address: '10' }
    // A fixture's id, known to be well formed
    const faction = { _id: '6b26f2406a7c9c7dea7be561' as FactionId, name: 'F', name_lower: 'f' }
    await loadRows(opened, {
      systems: [{ ...system, factions: [{ faction_id: faction._id, name: 'F', name_lower: 'f' }] }],
      factions: [faction],
      faction_presence: [{ faction_id: faction._id, system_id: system._id, position: 41, influence: 0.25 }],
    })
    const rows = await dumpRows(opened.pool)
    expect(rows.systems[0]).toMatchObject({ ...system, factions: [{ faction_id: faction._id, name: 'F' }] })
    expect(rows.faction_presence[0]).toMatchObject({ position: '41', influence: 0.25 })
    const lave = await opened.db
      .insertInto('systems')
      .values({ name: 'Lave', name_lower: 'lave', system_address: 20 })
      .returning('_id')
      .executeTakeFirstOrThrow()
    const next = await opened.db
      .insertInto('faction_presence')
      .values({ faction_id: faction._id, system_id: lave._id })
      .returning('position')
      .executeTakeFirstOrThrow()
    expect(Number(next.position)).toBeGreaterThan(41)
  })
})

describe('migration 0003: factions listed with 0 influence (upstream #234)', () => {
  it('ends leftover presences with a left entry, and keeps controlling and conflicting factions', async () => {
    await emptyTables(opened.pool)
    const id = (n: number) => `6b26f2406a7c9c7dea7be5${String(n).padStart(2, '0')}`
    const at = (hour: number) => new Date(Date.UTC(2026, 11, 20, hour)).toISOString()
    // Fixture ids, known to be well formed
    const controller = id(71) as FactionId
    const leftover = id(72) as FactionId
    const fighting = id(73) as FactionId
    const other = id(74) as FactionId
    const system = id(70)
    const ref = (factionId: string, name: string) => ({ faction_id: factionId, name, name_lower: name.toLowerCase() })
    const side = (factionId: string, name: string) => ({
      ...ref(factionId, name),
      station_id: null,
      stake: '',
      stake_lower: '',
      days_won: 0,
    })
    const presence = (factionId: string, influence: number) => ({
      faction_id: factionId,
      system_id: system,
      system_name: 'Test',
      system_name_lower: 'test',
      influence,
      updated_at: at(12),
    })
    const entry = (factionId: string, influence: number, hour: number) => ({
      faction_id: factionId,
      system_id: system,
      system: 'Test',
      system_lower: 'test',
      updated_at: at(hour),
      updated_by: 'EDDN',
      state: 'none',
      influence,
    })
    await loadRows(opened, {
      factions: [
        { _id: controller, name: 'Controller', name_lower: 'controller' },
        { _id: leftover, name: 'Leftover', name_lower: 'leftover' },
        { _id: fighting, name: 'Fighting', name_lower: 'fighting' },
        { _id: other, name: 'Other', name_lower: 'other' },
      ],
      systems: [
        {
          _id: system,
          name: 'Test',
          name_lower: 'test',
          system_address: '70',
          controlling_minor_faction_id: controller,
          factions: [
            ref(controller, 'Controller'),
            ref(leftover, 'Leftover'),
            ref(fighting, 'Fighting'),
            ref(other, 'Other'),
          ],
          conflicts: [
            { type: 'war', status: 'active', faction1: side(fighting, 'Fighting'), faction2: side(other, 'Other') },
          ],
        },
      ],
      faction_presence: [presence(controller, 0), presence(leftover, 0), presence(fighting, 0), presence(other, 0.5)],
      faction_history: [
        entry(controller, 0, 9),
        entry(leftover, 0, 7),
        entry(leftover, 0.1, 8),
        entry(leftover, 0, 9),
        entry(leftover, 0, 10),
        entry(other, 0.5, 9),
      ],
    })

    await opened.pool.query(readFileSync(path.join(MIGRATIONS_DIR, '0003_zero_influence_factions.sql'), 'utf8'))

    const presences = await opened.db
      .selectFrom('faction_presence')
      .select('faction_id')
      .orderBy('faction_id')
      .execute()
    expect(presences.map((p) => p.faction_id)).toEqual([controller, fighting, other])
    const history = await opened.db
      .selectFrom('faction_history')
      .select(['faction_id', 'influence', 'left', 'updated_at', 'updated_by'])
      .where('faction_id', '=', leftover)
      .orderBy('updated_at')
      .execute()
    // The real entry stays; the 0 ones go; it left at its first 0 after its last real entry
    expect(history).toEqual([
      { faction_id: leftover, influence: 0.1, left: null, updated_at: new Date(at(8)), updated_by: 'EDDN' },
      { faction_id: leftover, influence: 0, left: true, updated_at: new Date(at(9)), updated_by: 'Elite BGS' },
    ])
    // The controlling faction keeps its 0 entry
    const kept = await opened.db
      .selectFrom('faction_history')
      .select('_id')
      .where('faction_id', '=', controller)
      .execute()
    expect(kept).toHaveLength(1)
    const stored = await opened.db.selectFrom('systems').select('factions').executeTakeFirstOrThrow()
    expect(stored.factions.map((f) => f.name)).toEqual(['Controller', 'Fighting', 'Other'])
    await emptyTables(opened.pool)
  })
})
