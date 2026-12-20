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

'use strict'

// Tick queries for the public API.

const tickTimesModel = require('../models/tick_times_v5')

/**
 * Ticks newest first: those in the window, or only the latest without one. The window is on
 * when the tick happened (time), not when the record was written (updated_at): tick_listener
 * backfills old ticks with a recent updated_at.
 *
 * @param {{ from: Date, to: Date } | null} window
 */
async function listTicks(window) {
  const query = window ? { time: { $gte: window.from, $lte: window.to } } : {}
  const ticks = tickTimesModel.find(query, { __v: 0 }).sort({ time: -1 }).lean()
  return window ? ticks : ticks.limit(1)
}

module.exports = { listTicks }
