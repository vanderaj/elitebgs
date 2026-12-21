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

// The tick store. The rest of the service reaches the database only through these functions,
// which take and return plain values, so the storage behind them can change on its own.

import { listTickTimes as listTimes, saveTicks as save } from '@elitebgs/db'

import { db } from '../db.ts'

/** Store the ticks that aren't stored yet; a tick already present is left alone. Returns how many were new. */
export async function saveTicks(times: readonly Date[]): Promise<number> {
  return save(db, times)
}

/** Every stored tick time, oldest first. */
export async function listTickTimes(): Promise<Date[]> {
  return listTimes(db)
}

/** Remove every tick (tests only). */
export async function resetTicks(): Promise<void> {
  await db.deleteFrom('ticks').execute()
}
