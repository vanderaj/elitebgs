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

<template>
  <search-list
    title="Stations"
    search-label="Station name"
    example="Jameson Memorial"
    noun="stations"
    :headers="HEADERS"
    :search="search"
    :to-row="toRow"
    :item-route="(id) => ({ name: 'station-detail', params: { stationId: id } })"
    :filters="['faction']"
    :filter-text="owner ? ` owned by ${owner}` : ''"
  >
    <template #filters>
      <faction-picker v-model="owner" label="Owned by" hint="The faction that controls the station" />
    </template>
  </search-list>
</template>

<script setup lang="ts">
import { useHead } from '@unhead/vue'
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api, docsOf, nameSearch, type Station } from '@/api/client'
import FactionPicker from '@/components/bgs/FactionPicker.vue'
import SearchList, { type SearchRequest, type SearchRow } from '@/components/bgs/SearchList.vue'
import { FIELDS } from '@/fields'
import { useGameNamesStore } from '@/stores/gameNames'

useHead({ title: 'Stations' })

const names = useGameNamesStore()
const route = useRoute()
const router = useRouter()

// The owning faction lives in the URL (?faction=<name>), like the search, so it can be linked to
const owner = computed({
  get: () => (typeof route.query.faction === 'string' && route.query.faction ? route.query.faction : null),
  set: (name: string | null) =>
    void router.replace({ query: { ...route.query, faction: name ?? undefined, page: undefined } }),
})

const HEADERS = [
  { title: FIELDS.station.label, field: FIELDS.station, key: 'name', sortable: false },
  { title: FIELDS.system.label, field: FIELDS.system, key: 'system', sortable: false },
  { title: FIELDS.stationType.label, field: FIELDS.stationType, key: 'type', sortable: false },
  { title: FIELDS.government.label, field: FIELDS.government, key: 'government', sortable: false },
  { title: FIELDS.allegiance.label, field: FIELDS.allegiance, key: 'allegiance', sortable: false },
  { title: FIELDS.economy.label, field: FIELDS.economy, key: 'economy', sortable: false },
  { title: FIELDS.state.label, field: FIELDS.state, key: 'state', sortable: false },
]

async function search({ page, limit, text, filters, signal }: SearchRequest) {
  // The API needs a filter: with only a faction, every station it owns
  const name = text || !filters.faction ? nameSearch(text) : {}
  const faction = filters.faction ? { faction: [filters.faction] } : {}
  const { data } = await api.GET('/ebgs/v6/stations', {
    params: { query: { page, limit, ...name, ...faction } },
    signal,
  })
  return data ? { docs: docsOf<Station>(data), total: data.total } : null
}

function toRow(s: Station): SearchRow {
  return {
    id: s._id,
    name: s.name,
    system: s.system,
    type: names.name('station', s.type),
    government: names.name('government', s.government),
    allegiance: names.name('superpower', s.allegiance),
    economy: names.name('economy', s.economy),
    state: names.name('state', s.state),
  }
}
</script>
