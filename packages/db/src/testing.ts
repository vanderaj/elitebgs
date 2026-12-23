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

// Helpers for tests and the fixture tools: a fresh schema per test run, and loading and
// dumping table rows as JSON (test/fixtures/db/<table>.json).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { sql } from 'kysely'
import type pg from 'pg'

import { openDatabase, type DatabaseSettings, type OpenDatabase } from './connect.ts'
import { migrate } from './migrate.ts'

/** The tables in an order that satisfies the foreign keys (referenced tables first). */
export const TABLES = [
  'configs',
  'ticks',
  'users',
  'systems',
  'factions',
  'faction_presence',
  'stations',
  'installations',
  'system_history',
  'faction_history',
  'station_history',
] as const
export type TableName = (typeof TABLES)[number]

/** Rows as JSON: timestamps as ISO strings, jsonb as nested JSON, bigints as strings. */
export type TableRows = Partial<Record<TableName, Record<string, unknown>[]>>

// How each table's rows are sorted when dumped, so dumps compare and diff cleanly
const ORDER: Record<TableName, string> = {
  configs: '_id',
  ticks: 'time, _id',
  users: '_id',
  systems: '_id',
  factions: '_id',
  faction_presence: 'faction_id, position',
  stations: '_id',
  installations: '_id',
  system_history: 'system_id, updated_at, _id',
  faction_history: 'faction_id, system_id, updated_at, _id',
  station_history: 'station_id, updated_at, _id',
}

/**
 * Drop and recreate a schema, apply the migrations to it, and open it. Each test suite uses
 * its own schema (settings.schema), so suites and the development data never meet.
 */
export async function freshSchema(settings: DatabaseSettings & { schema: string }): Promise<OpenDatabase> {
  const opened = openDatabase(settings)
  // The name was checked by openDatabase; quote it anyway
  await opened.pool.query(`DROP SCHEMA IF EXISTS "${settings.schema}" CASCADE`)
  await opened.pool.query(`CREATE SCHEMA "${settings.schema}"`)
  await migrate(opened.pool, { log: () => undefined })
  return opened
}

/** Remove every row from the data tables (configs keeps its row), keeping the schema. */
export async function emptyTables(pool: pg.Pool): Promise<void> {
  await pool.query(`TRUNCATE ${TABLES.filter((table) => table !== 'configs').join(', ')}, sessions CASCADE`)
}

async function jsonColumns(pool: pg.Pool, table: string): Promise<Set<string>> {
  const { rows } = await pool.query<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = $1 AND data_type IN ('json', 'jsonb')`,
    [table],
  )
  return new Set(rows.map((row) => row.column_name))
}

/** Insert rows into the tables (in foreign-key order). A configs row replaces the existing one. */
export async function loadRows(opened: OpenDatabase, data: TableRows): Promise<void> {
  const { db, pool } = opened
  for (const table of TABLES) {
    const rows = data[table]
    if (!rows || rows.length === 0) continue
    if (table === 'configs') await pool.query('DELETE FROM configs')
    const json = await jsonColumns(pool, table)
    const values = rows.map((row) =>
      Object.fromEntries(
        Object.entries(row).map(([column, value]) => [column, json.has(column) ? JSON.stringify(value) : value]),
      ),
    )
    // In batches: PostgreSQL takes at most 65,535 parameters per statement
    for (let start = 0; start < values.length; start += 500) {
      await db
        .insertInto(table)
        .values(values.slice(start, start + 500))
        .execute()
    }
  }
  // Presences inserted with explicit positions: new ones must still come after them
  await sql`SELECT setval(pg_get_serial_sequence('faction_presence', 'position'),
                          greatest((SELECT max(position) FROM faction_presence), 1))`.execute(db)
}

/** Every table's rows, sorted, as JSON-ready objects. */
export async function dumpRows(pool: pg.Pool): Promise<Required<TableRows>> {
  const dump: TableRows = {}
  for (const table of TABLES) {
    const { rows } = await pool.query<Record<string, unknown>>(`SELECT * FROM ${table} ORDER BY ${ORDER[table]}`)
    // Through JSON: Dates become ISO strings, as in the fixture files
    dump[table] = JSON.parse(JSON.stringify(rows)) as Record<string, unknown>[]
  }
  // The loop filled every table
  return dump as Required<TableRows>
}

/** Read fixture files: <dir>/<table>.json for each table that has one. */
export function readFixtureRows(dir: string): Required<TableRows> {
  const data: TableRows = {}
  for (const table of TABLES) {
    try {
      data[table] = JSON.parse(readFileSync(path.join(dir, `${table}.json`), 'utf8')) as Record<string, unknown>[]
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
      data[table] = []
    }
  }
  // The loop filled every table
  return data as Required<TableRows>
}

/** Write fixture files: <dir>/<table>.json for each table with rows. Returns the counts written. */
export function writeFixtureRows(dir: string, data: TableRows): Partial<Record<TableName, number>> {
  mkdirSync(dir, { recursive: true })
  const counts: Partial<Record<TableName, number>> = {}
  for (const table of TABLES) {
    const rows = data[table]
    if (!rows || rows.length === 0) continue
    writeFileSync(path.join(dir, `${table}.json`), `${JSON.stringify(rows, null, 1)}\n`)
    counts[table] = rows.length
  }
  return counts
}
