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
    title="Systems"
    search-label="System name"
    example="Qa'wakana"
    noun="systems"
    :headers="HEADERS"
    :search="search"
    :to-row="toRow"
    :item-route="(id) => ({ name: 'system-detail', params: { systemId: id } })"
  >
    <monitored-links kind="systems" />
  </search-list>
</template>

<script setup lang="ts">
import { useHead } from '@unhead/vue'
import { api, docsOf, nameSearch, type System } from '@/api/client'
import MonitoredLinks from '@/components/account/MonitoredLinks.vue'
import SearchList, { type SearchRequest, type SearchRow } from '@/components/bgs/SearchList.vue'
import { FIELDS } from '@/fields'
import { useGameNamesStore } from '@/stores/gameNames'

useHead({ title: 'Systems' })

const names = useGameNamesStore()

const HEADERS = [
  { title: FIELDS.system.label, field: FIELDS.system, key: 'name', sortable: false },
  { title: FIELDS.government.label, field: FIELDS.government, key: 'government', sortable: false },
  { title: FIELDS.allegiance.label, field: FIELDS.allegiance, key: 'allegiance', sortable: false },
  { title: FIELDS.primaryEconomy.label, field: FIELDS.primaryEconomy, key: 'primaryEconomy', sortable: false },
  { title: FIELDS.secondaryEconomy.label, field: FIELDS.secondaryEconomy, key: 'secondaryEconomy', sortable: false },
  { title: FIELDS.state.label, field: FIELDS.state, key: 'state', sortable: false },
]

async function search({ page, limit, text, signal }: SearchRequest) {
  const { data } = await api.GET('/ebgs/v6/systems', {
    params: { query: { page, limit, ...nameSearch(text), minimal: true } },
    signal,
  })
  return data ? { docs: docsOf<System>(data), total: data.total } : null
}

function toRow(s: System): SearchRow {
  return {
    id: s._id,
    name: s.name,
    government: names.name('government', s.government),
    allegiance: names.name('superpower', s.allegiance),
    primaryEconomy: names.name('economy', s.primary_economy),
    secondaryEconomy: names.name('economy', s.secondary_economy),
    state: names.name('state', s.state),
  }
}
</script>
