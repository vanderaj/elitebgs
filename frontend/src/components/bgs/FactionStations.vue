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

<!-- The stations and settlements a faction controls, on its page: a page of them at a time,
     with a link to the station search filtered to the faction -->
<template>
  <section aria-labelledby="faction-stations">
    <h2 id="faction-stations" class="text-headline-small mt-8 mb-2">Stations</h2>
    <p role="status" class="text-body-medium mb-2">{{ status }}</p>
    <template v-if="total">
      <columns-help :fields="HEADERS.map((h) => h.field)" />
      <v-data-table-server
        mobile-breakpoint="sm"
        :headers="HEADERS"
        :items="rows"
        :items-length="total"
        :page="page"
        :items-per-page="limit"
        :items-per-page-options="pageSizeOptions(total)"
        :loading="loading"
        density="comfortable"
        item-value="id"
        aria-label="Stations"
        @update:page="(next: number) => (page = next)"
        @update:items-per-page="(size: number) => (limit = toPageSize(size))"
      >
        <template #loading><loading-outline shape="table" /></template>
        <template v-for="h in HEADERS" :key="h.key" #[`header.${h.key}`]>
          <column-header :field="h.field" />
        </template>
        <template #[`item.name`]="{ item }">
          <copy-name :name="item.name"
            ><router-link class="entity-link" :to="{ name: 'station-detail', params: { stationId: item.id } }">{{
              item.name
            }}</router-link></copy-name
          >
        </template>
        <template #[`item.system`]="{ item }">
          <copy-name v-if="item.system" :name="item.system"
            ><router-link
              v-if="item.systemId"
              class="entity-link"
              :to="{ name: 'system-detail', params: { systemId: item.systemId } }"
              >{{ item.system }}</router-link
            ><template v-else>{{ item.system }}</template></copy-name
          >
        </template>
      </v-data-table-server>
      <v-btn variant="text" color="primary" class="mt-2" :to="{ name: 'stations', query: { faction: name } }"
        >Search {{ name }}’s stations</v-btn
      >
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { api, docsOf, type Station } from '@/api/client'
import LoadingOutline from '@/components/LoadingOutline.vue'
import ColumnHeader from '@/components/bgs/ColumnHeader.vue'
import ColumnsHelp from '@/components/bgs/ColumnsHelp.vue'
import CopyName from '@/components/bgs/CopyName.vue'
import { useLatestRequest } from '@/composables/useLatestRequest'
import { PAGE_SIZES, type PageSize, pageSizeOptions, toPageSize } from '@/composables/usePagedList'
import { FIELDS } from '@/fields'
import { useGameNamesStore } from '@/stores/gameNames'
import { formatCount } from '@/utils/bgs'

const { id, name } = defineProps<{ id: string; name: string }>()

const HEADERS = [
  { title: FIELDS.station.label, field: FIELDS.station, key: 'name', sortable: false },
  { title: FIELDS.system.label, field: FIELDS.system, key: 'system', sortable: false },
  { title: FIELDS.stationType.label, field: FIELDS.stationType, key: 'type', sortable: false },
  { title: FIELDS.economy.label, field: FIELDS.economy, key: 'economy', sortable: false },
]

const names = useGameNamesStore()
const page = ref(1)
const limit = ref<PageSize>(PAGE_SIZES[0])
const stations = shallowRef<Station[]>([])
const total = ref(0)
const loading = ref(false)
const failed = ref(false)

const rows = computed(() =>
  stations.value.map((s) => ({
    id: s._id,
    name: s.name,
    system: s.system,
    systemId: s.system_id,
    type: s.type ? names.name('station', s.type) : 'Not known yet',
    economy: names.name('economy', s.economy),
  })),
)

const requests = useLatestRequest()
watch(
  () => [id, page.value, limit.value] as const,
  async ([factionId, p, size]) => {
    const signal = requests.start()
    loading.value = true
    const { data } = await api
      .GET('/ebgs/v6/stations', { params: { query: { factionId: [factionId], page: p, limit: size } }, signal })
      .catch(() => ({ data: undefined }))
    if (signal.aborted) return
    failed.value = !data
    stations.value = docsOf<Station>(data)
    total.value = data?.total ?? 0
    loading.value = false
  },
  { immediate: true },
)
// Another faction's page, or another page size, starts at the first page of stations
watch(
  () => [id, limit.value],
  () => (page.value = 1),
)

const status = computed(() => {
  if (loading.value && !total.value) return 'Loading the stations…'
  if (failed.value) return 'Could not load the stations. Try again later.'
  if (!total.value) return `${name} controls no station or settlement that Elite BGS has seen.`
  const first = (page.value - 1) * limit.value + 1
  const last = first + stations.value.length - 1
  const kinds = total.value === 1 ? 'station or settlement' : 'stations and settlements'
  return `${name} controls ${formatCount(total.value)} ${kinds} that Elite BGS has seen: ${first} to ${last}.`
})
</script>

<style scoped>
.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
</style>
