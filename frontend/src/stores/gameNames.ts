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

import { defineStore } from 'pinia'
import { ref } from 'vue'
import { api, type InGameIds } from '@/api/client'

export type NameKind = keyof InGameIds

// Factions store their government as a bare word ("democracy"); systems and stations use the
// game's symbol ("$government_democracy;"). Try both.
const SYMBOL_PREFIX: Partial<Record<NameKind, string>> = { government: 'government', economy: 'economy' }

// "civil war" -> "Civil War", "$economy_hightech;" -> "Hightech": better than a raw symbol
export function fallbackName(value: string): string {
  return value
    .replace(/^\$(?:[a-z]+_)*?([a-z]+);$/i, '$1')
    .split(/[\s_]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ')
}

// Display names for the game's symbols (states, governments, economies...), from /ingameids
export const useGameNamesStore = defineStore('gameNames', () => {
  const ids = ref<InGameIds | null>(null)
  let loading: Promise<void> | null = null

  const load = () => {
    loading ??= api
      .GET('/ingameids/all')
      .then(({ data }) => {
        ids.value = data ?? null
        if (!data) loading = null
      })
      .catch(() => {
        // Names fall back to tidied symbols; try again on the next page that needs them
        loading = null
      })
    return loading
  }

  const name = (kind: NameKind, value: string | null | undefined): string => {
    if (!value) return ''
    const table = ids.value?.[kind]
    const key = value.toLowerCase()
    const prefix = SYMBOL_PREFIX[kind]
    const found = table?.[key] ?? (prefix ? table?.[`$${prefix}_${key};`] : undefined)
    return found?.name ?? fallbackName(value)
  }

  return { ids, load, name }
})
