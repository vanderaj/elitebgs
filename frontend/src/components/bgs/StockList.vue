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

<!-- The stations whose latest outfitting or shipyard report sells every module or ship chosen and
     matches the filters, a page at a time: nearest a system, newest first or nearest the arrival star. -->
<template>
  <section aria-labelledby="stock-list">
    <h2 id="stock-list" class="text-headline-small mb-2">{{ heading }}</h2>
    <nearby-controls
      :near-system="view.nearSystem"
      :max-distance="view.maxDistance"
      :sort="sort"
      :sorts="sorts"
      @change="(next) => emit('change', next)"
    />
    <p role="status" class="text-body-medium mb-2">{{ status }}</p>
    <template v-if="total">
      <columns-help :fields="headers.map((h) => h.field)" />
      <v-data-table-server
        mobile-breakpoint="sm"
        :headers="headers"
        :items="stations"
        :items-length="total"
        :page="page"
        :items-per-page="limit"
        :items-per-page-options="pageSizeOptions(total)"
        :loading="loading"
        density="compact"
        item-value="market_id"
        :aria-label="heading"
        @update:page="(next: number) => (page = next)"
        @update:items-per-page="(size: number) => (limit = toPageSize(size))"
      >
        <template #loading><loading-outline shape="table" /></template>
        <template v-for="h in headers" :key="h.key" #[`header.${h.key}`]>
          <column-header :field="h.field" />
        </template>
        <template #[`item.station`]="{ item }">
          <copy-name :name="item.station.name"
            ><router-link
              class="entity-link"
              :to="{ name: 'station-detail', params: { stationId: item.station._id } }"
              >{{ item.station.name }}</router-link
            ></copy-name
          >
          <span v-if="item.station.type" class="detail-note">{{ names.name('station', item.station.type) }}</span>
        </template>
        <template #[`item.system`]="{ item }">
          <copy-name v-if="item.system" :name="item.system.name"
            ><router-link class="entity-link" :to="{ name: 'system-detail', params: { systemId: item.system._id } }">{{
              item.system.name
            }}</router-link></copy-name
          >
        </template>
        <template #[`item.distance`]="{ item }">{{
          item.distance === undefined ? '' : formatLightYears(item.distance)
        }}</template>
        <template #[`item.arrival`]="{ item }">{{
          item.station.distance_from_star === undefined ? '' : formatLightSeconds(item.station.distance_from_star)
        }}</template>
        <template #[`item.owner`]="{ item }">
          <copy-name v-if="item.owner" :name="item.owner.name"
            ><router-link class="entity-link" :to="{ name: 'faction-detail', params: { factionId: item.owner._id } }">{{
              item.owner.name
            }}</router-link></copy-name
          >
        </template>
        <template #[`item.states`]="{ item }"><state-chips :states="item.owner_active_states" /></template>
        <template #[`item.security`]="{ item }">{{ SECURITY_LABELS[item.security_level] }}</template>
        <template #[`item.government`]="{ item }">{{ names.name('government', item.government) }}</template>
        <template #[`item.population`]="{ item }">{{
          item.population === undefined ? '' : formatCount(item.population)
        }}</template>
        <template #[`item.origin`]="{ item }">{{ ORIGIN_LABELS[item.origin] }}</template>
        <template #[`item.updated`]="{ item }"><updated-at :time="item.updated_at" compact /></template>
      </v-data-table-server>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { docsOf } from '@/api/client'
import { MarketQueryError } from '@/api/markets'
import { fetchOutfitting, fetchShipyards, type StockListing } from '@/api/outfitting'
import LoadingOutline from '@/components/LoadingOutline.vue'
import ColumnHeader from '@/components/bgs/ColumnHeader.vue'
import ColumnsHelp from '@/components/bgs/ColumnsHelp.vue'
import CopyName from '@/components/bgs/CopyName.vue'
import NearbyControls from '@/components/bgs/NearbyControls.vue'
import StateChips from '@/components/bgs/StateChips.vue'
import UpdatedAt from '@/components/bgs/UpdatedAt.vue'
import { useLatestRequest } from '@/composables/useLatestRequest'
import { PAGE_SIZES, type PageSize, pageSizeOptions, toPageSize } from '@/composables/usePagedList'
import { FIELDS, type Field } from '@/fields'
import { useGameNamesStore } from '@/stores/gameNames'
import { formatCount } from '@/utils/bgs'
import { SORT_LABELS } from '@/utils/markets'
import { STOCK_SORTS, stockListQuery, stockSort, type StockView } from '@/utils/outfitting'
import { formatLightSeconds, formatLightYears, ORIGIN_LABELS, SECURITY_LABELS } from '@/utils/stationFilters'

const { view, itemNames } = defineProps<{ view: StockView; itemNames: string }>()
const emit = defineEmits<{ change: [Partial<StockView>] }>()

const names = useGameNamesStore()
const page = ref(1)
const limit = ref<PageSize>(PAGE_SIZES[0])
const stations = shallowRef<StockListing[]>([])
const total = ref(0)
const loading = ref(false)
const failure = ref<string | null>(null)
const requests = useLatestRequest()

// Nearest first needs a system to measure from
const sort = computed(() => stockSort(view))
const sorts = computed(() => STOCK_SORTS.filter((s) => s !== 'distance' || view.nearSystem))

// What the list is of, without the page: a change to it starts again at page 1
const listKey = computed(() => JSON.stringify([view.kind, stockListQuery(view, 1, 10)]))
watch([listKey, limit], () => (page.value = 1))

watch(
  () => [listKey.value, page.value, limit.value] as const,
  async ([, p, size]) => {
    const request = stockListQuery(view, p, size)
    if (!request) return
    const { items, ...query } = request
    const signal = requests.start()
    loading.value = true
    failure.value = null
    try {
      const answer =
        view.kind === 'modules'
          ? await fetchOutfitting({ ...query, module: items }, { signal })
          : await fetchShipyards({ ...query, ship: items }, { signal })
      if (signal.aborted) return
      stations.value = docsOf<StockListing>(answer)
      total.value = answer.total
    } catch (err) {
      if (signal.aborted) return
      stations.value = []
      total.value = 0
      failure.value =
        err instanceof MarketQueryError ? err.message : 'The stations could not be loaded. Try again later.'
    }
    loading.value = false
  },
  { immediate: true },
)

const heading = computed(() => `Where to buy ${itemNames}`)

const status = computed(() => {
  if (loading.value && !total.value) return 'Loading the stations…'
  if (failure.value) return failure.value
  const near = view.nearSystem ? ` within ${String(view.maxDistance)} ly of ${view.nearSystem}` : ''
  if (!total.value) return `No station${near} that matches the filters sells ${itemNames}.`
  const first = (page.value - 1) * limit.value + 1
  const last = first + stations.value.length - 1
  const verb = total.value === 1 ? 'station sells' : 'stations sell'
  return `${formatCount(total.value)} ${verb} ${itemNames}${near}: ${String(first)} to ${String(last)}, ${SORT_LABELS[sort.value].toLowerCase()} first.`
})

interface Header {
  title: string
  field: Field
  key: string
  sortable: false
  align?: 'end'
  minWidth?: string
}

function header(field: Field, key: string, more: { align?: 'end'; minWidth?: string } = {}): Header {
  return { title: field.label, field, key, sortable: false, ...more }
}

const headers = computed((): Header[] => [
  header(FIELDS.station, 'station', { minWidth: '180px' }),
  header(FIELDS.system, 'system', { minWidth: '160px' }),
  ...(view.nearSystem ? [header(FIELDS.distanceLy, 'distance', { align: 'end' })] : []),
  header(FIELDS.distance, 'arrival', { align: 'end' }),
  header(FIELDS.stationOwner, 'owner', { minWidth: '160px' }),
  header(FIELDS.ownerStates, 'states', { minWidth: '160px' }),
  header(FIELDS.security, 'security'),
  header(FIELDS.government, 'government'),
  header(FIELDS.population, 'population', { align: 'end' }),
  header(FIELDS.origin, 'origin'),
  header(FIELDS.stockReported, 'updated', { minWidth: '150px' }),
])
</script>

<style scoped>
.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
.detail-note {
  display: block;
  font-size: 0.8125rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
</style>
