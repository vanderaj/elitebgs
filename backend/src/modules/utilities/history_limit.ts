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

// Limits on the history the API returns with factions and systems. A large faction's history
// grows fast (The Dukes of Mikunn, in 2,000+ systems, gains over 200 entries a day), and an
// unbounded window used to fail with a 500 once MongoDB's 100 MB $lookup limit was reached.

import { HttpError } from './http_error.ts'

// The most history entries one faction or system may return in one list
export const MAX_HISTORY = 10000

/** Throw a 400 if any document in an API page has a history list over the limit. */
export function checkHistoryLimit<TPage extends { docs: Record<string, unknown>[] }>(
  page: TPage,
  fields: string[],
): TPage {
  for (const doc of page.docs) {
    for (const field of fields) {
      const list = doc[field]
      if (Array.isArray(list) && list.length > MAX_HISTORY) {
        throw new HttpError(
          400,
          `More than ${String(MAX_HISTORY)} history entries for ${String(doc.name)}: use a shorter time window (timeMin, timeMax)`,
        )
      }
    }
  }
  return page
}
