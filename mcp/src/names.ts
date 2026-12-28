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

// The game's display names for stored values (states, economies, governments, ...), from the
// API's in-game names. The API stores FDev symbols such as `$government_democracy;`: tools show
// the display name ("Democracy") and accept it, or the stored value, in filters.

import type { InGameIds } from './api/client.ts'

export type NameKind = 'state' | 'superpower' | 'economy' | 'government' | 'security' | 'station' | 'happiness'

/** Lookups in one copy of the in-game names. */
export class Names {
  readonly #ids: InGameIds

  constructor(ids: InGameIds) {
    this.#ids = ids
  }

  /** The display name of a stored value; the value itself when it has none (new to the game). */
  label(kind: NameKind, value: string | null | undefined): string | undefined {
    if (value === null || value === undefined || value === '') return undefined
    return this.#table(kind)[value.toLowerCase()]?.name ?? this.#table(kind)[value]?.name ?? value
  }

  /**
   * The stored value for a display name or stored value typed by a user, ignoring case, or
   * undefined when there is none. Several stored values may share a display name ("None"): the
   * first is taken.
   */
  value(kind: NameKind, input: string): string | undefined {
    const wanted = input.trim().toLowerCase()
    const table = this.#table(kind)
    for (const [value, { name }] of Object.entries(table)) {
      if (value.toLowerCase() === wanted || name.toLowerCase() === wanted) return value
    }
    return undefined
  }

  /** The display names of a kind, sorted and without repeats: for error messages. */
  choices(kind: NameKind): string[] {
    return [...new Set(Object.values(this.#table(kind)).map(({ name }) => name))].sort((a, b) => a.localeCompare(b))
  }

  /** The whole table, for the reference resource. */
  get all(): InGameIds {
    return this.#ids
  }

  #table(kind: NameKind): Record<string, { name: string }> {
    return this.#ids[kind]
  }
}

/**
 * Loads the names on first use and again after maxAgeMs; a failed reload keeps the old copy.
 * Concurrent callers share one request.
 */
export function cachedNames(load: () => Promise<InGameIds>, { maxAgeMs = 60 * 60 * 1000 } = {}) {
  let names: Names | undefined
  let loadedAt = 0
  let loading: Promise<Names> | undefined
  return async (): Promise<Names> => {
    if (names && Date.now() - loadedAt < maxAgeMs) return names
    loading ??= load()
      .then((ids) => {
        names = new Names(ids)
        loadedAt = Date.now()
        return names
      })
      .catch((err: unknown) => {
        if (names) return names
        throw err
      })
      .finally(() => {
        loading = undefined
      })
    return loading
  }
}
