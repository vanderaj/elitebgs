<!--
  Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay

  Licensed under the Apache License, Version 2.0 (the "License");
  you may not use this file except in compliance with the License.
  You may obtain a copy of the License at

  http://www.apache.org/licenses/LICENSE-2.0

  Unless required by applicable law or agreed to in writing, software
  distributed under the License is distributed on an "AS IS" BASIS,
  WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
  See the License for the specific language governing permissions and
  limitations under the License.
-->
<!-- The home page's search: one box that finds systems, factions and stations together, showing
     the first few matches of each as you type, with a link to the full search for each kind.
     Searches wait for a pause in typing, and a newer search cancels the one still running, so
     typing stays well within the API's rate limit. -->
<template>
  <section aria-labelledby="quick-search-title" class="mb-8">
    <h2 id="quick-search-title" class="text-title-large mb-2">Find a system, faction or station</h2>
    <v-text-field
      v-model="text"
      type="search"
      label="Name"
      :hint="`At least ${QUICK_SEARCH_MIN} characters. Matches the start of a name, or anywhere in it from 3 characters`"
      persistent-hint
      clearable
      autocomplete="off"
      spellcheck="false"
      :prepend-inner-icon="mdiMagnify"
      class="quick-search-field"
      @update:model-value="onInput"
    />
    <p class="text-body-medium my-2" role="status">{{ status }}</p>
    <v-row v-if="results">
      <v-col v-for="kind in KINDS" :key="kind.key" cols="12" md="4">
        <h3 class="text-title-medium mb-1">{{ kind.title }}</h3>
        <p v-if="!results[kind.key].total" class="text-body-medium text-medium-emphasis">No matches</p>
        <ul v-else class="quick-results">
          <li v-for="item in shown(kind.key)" :key="item.id">
            <router-link class="entity-link" :to="item.to">{{ item.name }}</router-link>
            <span v-if="item.detail" class="text-body-small text-medium-emphasis"> in {{ item.detail }}</span>
          </li>
        </ul>
        <router-link
          v-if="results[kind.key].total > SHOWN"
          class="entity-link text-body-medium"
          :to="{ name: kind.key, query: { q: searched } }"
          >All {{ formatCount(results[kind.key].total) }} {{ kind.noun }}</router-link
        >
      </v-col>
    </v-row>
  </section>
</template>

<script setup lang="ts">
import { mdiMagnify } from '@mdi/js'
import { computed, ref, shallowRef } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { QUICK_SEARCH_MIN, type QuickResults, quickSearch, RateLimitedError } from '@/api/search'
import { useDebounce } from '@/composables/useDebounce'
import { useLatestRequest } from '@/composables/useLatestRequest'
import { countOf, formatCount } from '@/utils/bgs'

type Kind = keyof QuickResults

const KINDS = [
  { key: 'systems', title: 'Systems', noun: 'systems' },
  { key: 'factions', title: 'Factions', noun: 'factions' },
  { key: 'stations', title: 'Stations', noun: 'stations' },
] as const satisfies readonly { key: Kind; title: string; noun: string }[]

// Matches shown of each kind; the rest are a link away
const SHOWN = 5

const text = ref('')
const searched = ref('')
const results = shallowRef<QuickResults | null>(null)
const state = ref<'idle' | 'loading' | 'done' | 'limited' | 'failed'>('idle')
const requests = useLatestRequest()
const debounce = useDebounce(300)

const status = computed(() => {
  switch (state.value) {
    case 'idle':
      return ''
    case 'loading':
      return 'Searching…'
    case 'limited':
      return 'Too many searches in a short time. Wait a minute and try again.'
    case 'failed':
      return 'The search failed. Try again.'
    case 'done': {
      const r = results.value
      if (!r) return ''
      const total = r.systems.total + r.factions.total + r.stations.total
      return total
        ? `Matches: ${countOf(r.systems.total, 'system')}, ${countOf(r.factions.total, 'faction')} and ${countOf(r.stations.total, 'station')}`
        : `Nothing matches “${searched.value}”`
    }
  }
  return ''
})

interface ShownItem {
  id: string
  name: string
  detail?: string
  to: RouteLocationRaw
}

function shown(kind: Kind): ShownItem[] {
  const r = results.value
  if (!r) return []
  switch (kind) {
    case 'systems':
      return r.systems.docs
        .slice(0, SHOWN)
        .map((s) => ({ id: s._id, name: s.name, to: { name: 'system-detail', params: { systemId: s._id } } }))
    case 'factions':
      return r.factions.docs
        .slice(0, SHOWN)
        .map((f) => ({ id: f._id, name: f.name, to: { name: 'faction-detail', params: { factionId: f._id } } }))
    case 'stations':
      return r.stations.docs.slice(0, SHOWN).map((s) => ({
        id: s._id,
        name: s.name,
        detail: s.system,
        to: { name: 'station-detail', params: { stationId: s._id } },
      }))
  }
}

function onInput(value: string | null) {
  const query = (value ?? '').trim()
  requests.cancel()
  if (query.length < QUICK_SEARCH_MIN) {
    debounce.cancel()
    results.value = null
    state.value = 'idle'
    return
  }
  debounce.run(() => void search(query))
}

async function search(query: string) {
  const signal = requests.start()
  state.value = 'loading'
  try {
    const found = await quickSearch(query, { signal })
    if (signal.aborted) return
    results.value = found
    searched.value = query
    state.value = 'done'
  } catch (err) {
    if (signal.aborted) return
    results.value = null
    state.value = err instanceof RateLimitedError ? 'limited' : 'failed'
  }
}
</script>

<style scoped>
.quick-search-field {
  max-width: 36rem;
}

.quick-results {
  list-style: none;
  padding: 0;
  margin: 0 0 4px;
}

.quick-results li {
  padding-block: 2px;
}

.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
</style>
