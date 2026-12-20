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

import mongoose from 'mongoose'

const tickTimeSchema = new mongoose.Schema({
  // One document per tick: saveTicks upserts on time
  time: { type: Date, index: { unique: true } },
  updated_at: Date,
})

// The collection is ticktimesv4 (model file tick_times_v5.js in the other services)
const TickTime = mongoose.model('tickTimesV4', tickTimeSchema)

/** Store the ticks that aren't stored yet; a tick already present is left alone. Returns how many were new. */
export async function saveTicks(times: readonly Date[]): Promise<number> {
  if (times.length === 0) return 0
  const now = new Date()
  const result = await TickTime.bulkWrite(
    times.map((time) => ({
      updateOne: {
        filter: { time },
        update: { $setOnInsert: { time, updated_at: now } },
        upsert: true,
      },
    })),
    { ordered: false },
  )
  return result.upsertedCount
}

/** Every stored tick time, oldest first. */
export async function listTickTimes(): Promise<Date[]> {
  const docs = await TickTime.find({}, { time: 1 }).sort({ time: 1 }).lean()
  return docs.flatMap((doc) => (doc.time ? [doc.time] : []))
}

/** Remove every tick and make sure the indexes exist (tests only). */
export async function resetTicks(): Promise<void> {
  await TickTime.deleteMany({})
  await TickTime.init()
}
