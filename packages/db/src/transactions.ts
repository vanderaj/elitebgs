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

// Transactions that queries join without being handed the transaction: inTransaction runs a
// function with the transaction in AsyncLocalStorage, and a data module that asks
// queryRunner(db) for its database gets the transaction while one is open. The listener
// writes each message's records and history this way, all or nothing.

import { AsyncLocalStorage } from 'node:async_hooks'

import type { Kysely, Transaction } from 'kysely'

import type { Database } from './schema.ts'
import { isRetryable } from './values.ts'

const current = new AsyncLocalStorage<Transaction<Database>>()

/** The open transaction when called inside inTransaction, otherwise db itself. */
export function queryRunner(db: Kysely<Database>): Kysely<Database> {
  return current.getStore() ?? db
}

/**
 * Run fn in a transaction. Messages are processed concurrently, so two can race to create the
 * same new system, faction or station: the unique keys make the loser fail, and a retry finds
 * the record the winner created. Deadlocks and serialization failures are retried the same way.
 * Inside an open transaction fn simply joins it.
 */
export async function inTransaction<T>(db: Kysely<Database>, fn: () => Promise<T>, attempts = 3): Promise<T> {
  if (current.getStore()) return fn()
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.transaction().execute(async (trx) => current.run(trx, fn))
    } catch (err) {
      if (!isRetryable(err) || attempt >= attempts) throw err
    }
  }
}
