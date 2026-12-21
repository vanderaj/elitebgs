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

// Tick queries for the public API.

import { listTicks as listStoredTicks, type Tick } from '@elitebgs/db'

import { db } from '../db.ts'

export type { Tick } from '@elitebgs/db'

/**
 * Ticks newest first: those in the window, or only the latest without one. The window is on
 * when the tick happened (time), not when the row was written (updated_at).
 */
export async function listTicks(window: { from: Date; to: Date } | null): Promise<Tick[]> {
  return listStoredTicks(db, window)
}
