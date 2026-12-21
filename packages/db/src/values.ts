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

// Small helpers for writing values.

import type { RecordId } from './schema.ts'

/** A value for a jsonb column: pg would send a JS array as a PostgreSQL array, so send JSON text. */
export function json(value: unknown): string {
  return JSON.stringify(value)
}

/** Record ids: 24 lowercase hex characters (the object_id domain). */
export const OBJECT_ID = /^[0-9a-f]{24}$/

/** Whether an id from a request can name a record. The API also accepts uppercase hex. */
export function isObjectId(id: string): boolean {
  return /^[0-9a-f]{24}$/i.test(id)
}

/** An id from a request in the stored form (lowercase). */
export function normalizeId(id: string): string {
  return id.toLowerCase()
}

/**
 * An id from outside (a request, a file) as a record id of the kind `TId`, in the stored form; null
 * when it can't name a record. The way a string becomes a branded id outside a database read.
 */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the caller names the kind of id
export function toId<TId extends RecordId>(id: string): TId | null {
  return isObjectId(id) ? (normalizeId(id) as TId) : null
}

/** Whether a PostgreSQL error is a unique-key violation (SQLSTATE 23505). */
export function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === '23505'
}

/** Whether a transaction failed only because a concurrent one got in its way (worth retrying). */
export function isRetryable(err: unknown): boolean {
  if (typeof err !== 'object' || err === null || !('code' in err)) return false
  // unique violation (a concurrent insert of the same key), serialization failure, deadlock
  return err.code === '23505' || err.code === '40001' || err.code === '40P01'
}
