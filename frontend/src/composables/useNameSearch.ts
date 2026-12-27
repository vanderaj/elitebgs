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

// A name search for a v-autocomplete: bind `text` to its search, `options` to its items and
// `noDataText` to its no-data-text. Searches once typing pauses; a newer search, or clearing the
// box, aborts the one in progress, so an old answer never shows up later.

import { computed, ref, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { api, docsOf, nameSearch } from '@/api/client'
import { useDebounce } from '@/composables/useDebounce'
import { useLatestRequest } from '@/composables/useLatestRequest'

export interface NameOption {
  id: string
  name: string
}

// `chosen` gives the name of the option just picked: the box then shows it, which isn't a new search
export function useNameSearch(
  kind: MaybeRefOrGetter<'factions' | 'systems'>,
  { chosen }: { chosen: () => string | undefined },
) {
  const noun = computed(() => (toValue(kind) === 'factions' ? 'faction' : 'system'))
  const text = ref('')
  const options = ref<NameOption[]>([])
  const searching = ref(false)

  const noDataText = computed(() =>
    searching.value ? 'Searching…' : text.value.trim() ? `No ${noun.value} matches that` : 'Type to search',
  )

  async function search(typed: string, signal: AbortSignal): Promise<NameOption[]> {
    const query = { query: { ...nameSearch(typed), minimal: true, page: 1 } }
    const { data } =
      toValue(kind) === 'factions'
        ? await api.GET('/ebgs/v6/factions', { params: query, signal })
        : await api.GET('/ebgs/v6/systems', { params: query, signal })
    return docsOf<NameOption & { _id: string }>(data).map((d) => ({ id: d._id, name: d.name }))
  }

  const typing = useDebounce(300)
  const requests = useLatestRequest()

  async function runSearch(q: string) {
    const signal = requests.start()
    searching.value = true
    const found = await search(q, signal).catch(() => [])
    if (signal.aborted) return
    options.value = found
    searching.value = false
  }

  watch(text, (value) => {
    typing.cancel()
    requests.cancel()
    searching.value = false
    const q = (value ?? '').trim()
    if (!q || q === chosen()) {
      options.value = []
      return
    }
    typing.run(() => void runSearch(q))
  })

  function clear() {
    text.value = ''
    options.value = []
  }

  return { noun, text, options, searching, noDataText, clear }
}
