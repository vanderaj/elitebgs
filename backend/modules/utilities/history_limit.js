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

// Limits on the history the API returns with factions and systems. A large faction's history
// grows fast (The Dukes of Mikunn, in 2,000+ systems, gains over 200 entries a day), and an
// unbounded window used to fail with a 500 once MongoDB's 100 MB $lookup limit was reached.

const { HttpError } = require('./http_error')

// The most history entries one faction or system may return in one list
const MAX_HISTORY = 10000

// Faction history entries once carried every system the faction was in (`systems`), which
// made a large faction's entries megabytes each. The listener no longer writes the list and
// the migration 20261221-faction-history-left removes it; until a database is migrated, drop
// it as early as possible in the lookup, before any $group copies it.
const dropSystemLists = { $project: { systems: 0 } }

// Stop a lookup one entry past the limit: enough to know it was exceeded
const capHistory = { $limit: MAX_HISTORY + 1 }

/**
 * Throw a 400 if any document in an API page has a history list over the limit.
 *
 * @param {{ docs: object[] }} page an aggregatePaginate result
 * @param {string[]} fields the history lists to check
 */
function checkHistoryLimit(page, fields) {
  for (const doc of page.docs) {
    for (const field of fields) {
      if (Array.isArray(doc[field]) && doc[field].length > MAX_HISTORY) {
        throw new HttpError(
          400,
          `More than ${MAX_HISTORY} history entries for ${doc.name}: use a shorter time window (timeMin, timeMax)`,
        )
      }
    }
  }
  return page
}

module.exports = { MAX_HISTORY, dropSystemLists, capHistory, checkHistoryLimit }
