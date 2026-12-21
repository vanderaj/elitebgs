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

// Ticks: tick_listener writes them, the backend's API reads them.

import type { Kysely } from 'kysely'

import type { Database } from './schema.ts'

/** A tick as the API returns it. */
export interface Tick {
  _id: string
  time: Date
  updated_at: Date | null
}

/** Store the ticks that aren't stored yet; one already present is left alone. Returns how many were new. */
export async function saveTicks(db: Kysely<Database>, times: readonly Date[]): Promise<number> {
  if (times.length === 0) return 0
  const now = new Date()
  const inserted = await db
    .insertInto('ticks')
    .values(times.map((time) => ({ time, updated_at: now })))
    .onConflict((conflict) => conflict.column('time').doNothing())
    .returning('_id')
    .execute()
  return inserted.length
}

/** Every stored tick time, oldest first. */
export async function listTickTimes(db: Kysely<Database>): Promise<Date[]> {
  const rows = await db.selectFrom('ticks').select('time').orderBy('time').execute()
  return rows.map((row) => row.time)
}

/**
 * Ticks newest first: those in the window, or only the latest without one. The window is on
 * when the tick happened (time), not when the row was written (updated_at): tick_listener
 * backfills old ticks with a recent updated_at.
 */
export async function listTicks(db: Kysely<Database>, window: { from: Date; to: Date } | null): Promise<Tick[]> {
  let query = db.selectFrom('ticks').select(['_id', 'time', 'updated_at']).orderBy('time', 'desc')
  query = window ? query.where('time', '>=', window.from).where('time', '<=', window.to) : query.limit(1)
  return query.execute()
}
