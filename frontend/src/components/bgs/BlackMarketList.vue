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

<!-- The stations with a black market whose latest market report matches the filters, a page at a
     time: newest first, nearest a system or nearest the arrival star. With illegal cargo chosen,
     only those where it is illegal, with its galactic average price as a guide. -->
<template>
  <section aria-labelledby="black-market-list">
    <h2 id="black-market-list" class="text-headline-small mb-2">{{ heading }}</h2>
    <p class="text-body-medium mb-4">
      Black markets buy stolen cargo, and goods illegal at the station. Nothing shared through EDDN says what they pay,
      so no prices are shown.
      <router-link class="entity-link" :to="{ name: 'guide', hash: '#black-markets' }">About black markets</router-link>
    </p>
    <nearby-controls
      :near-system="view.nearSystem"
      :max-distance="view.maxDistance"
      :sort="sort"
      :sorts="sorts"
      @change="(next) => emit('change', next)"
    />
    <p role="status" class="text-body-medium mb-2">{{ status }}</p>
    <p v-if="averagePrice !== null" class="text-body-medium mb-2">
      Galactic average price of {{ commodityName }}: {{ formatCredits(averagePrice) }} a tonne, as markets list it. A
      guide to its value, not what a black market pays.
    </p>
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
        <template #[`item.illegal`]="{ item }">{{ illegalList(item) }}</template>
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
        <template #[`item.updated`]="{ item }"><updated-at :time="item.updated_at" compact /></template>
      </v-data-table-server>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { docsOf } from '@/api/client'
import { type BlackMarket, fetchBlackMarkets, MarketQueryError } from '@/api/markets'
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
import {
  BLACK_MARKET_SORTS,
  blackMarketQuery,
  blackMarketSort,
  formatCredits,
  formatLightYears,
  illegalList,
  type MarketView,
  SECURITY_LABELS,
  SORT_LABELS,
} from '@/utils/markets'

const { view, commodityName } = defineProps<{ view: MarketView; commodityName: string }>()
const emit = defineEmits<{ change: [Partial<MarketView>] }>()

const names = useGameNamesStore()
const page = ref(1)
const limit = ref<PageSize>(PAGE_SIZES[0])
const stations = shallowRef<BlackMarket[]>([])
const total = ref(0)
const averagePrice = ref<number | null>(null)
const loading = ref(false)
const failure = ref<string | null>(null)
const requests = useLatestRequest()

const sort = computed(() => blackMarketSort(view))
const sorts = computed(() => BLACK_MARKET_SORTS.filter((s) => s !== 'distance' || view.nearSystem))
// Only stations where it is illegal: with a commodity, carried as illegal cargo
const illegal = computed(() => (view.commodity && view.cargo === 'illegal' ? commodityName : null))

// What the list is of, without the page: a change to it starts again at page 1
const listKey = computed(() => JSON.stringify(blackMarketQuery(view, 1, 10)))
watch([listKey, limit], () => (page.value = 1))

watch(
  () => [listKey.value, page.value, limit.value] as const,
  async ([, p, size]) => {
    const query = blackMarketQuery(view, p, size)
    if (!query) return
    const signal = requests.start()
    loading.value = true
    failure.value = null
    try {
      const answer = await fetchBlackMarkets(query, { signal })
      if (signal.aborted) return
      stations.value = docsOf<BlackMarket>(answer)
      total.value = answer.total
      averagePrice.value = answer.average_price ?? null
    } catch (err) {
      if (signal.aborted) return
      stations.value = []
      total.value = 0
      averagePrice.value = null
      failure.value =
        err instanceof MarketQueryError ? err.message : 'The black markets could not be loaded. Try again later.'
    }
    loading.value = false
  },
  { immediate: true },
)

const heading = computed(() => (illegal.value ? `Black markets where ${illegal.value} is illegal` : 'Black markets'))

const status = computed(() => {
  if (loading.value && !total.value) return 'Loading the black markets…'
  if (failure.value) return failure.value
  const near = view.nearSystem ? ` within ${String(view.maxDistance)} ly of ${view.nearSystem}` : ''
  const where = illegal.value ? ` that reported ${illegal.value} as illegal` : ''
  if (!total.value) return `No station with a black market${near}${where} matches the filters.`
  const first = (page.value - 1) * limit.value + 1
  const last = first + stations.value.length - 1
  const count = total.value === 1 ? 'station has a black market' : 'stations have a black market'
  const which = illegal.value ? `, and reported ${illegal.value} as illegal,` : ''
  return `${formatCount(total.value)} ${count}${near}${which} matching the filters: ${String(first)} to ${String(last)}, ${SORT_LABELS[sort.value].toLowerCase()} first.`
})

// 412.4 -> "412 ls"
function formatLightSeconds(value: number): string {
  return `${Math.round(value).toLocaleString('en-GB')} ls`
}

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
  header(FIELDS.illegalHere, 'illegal', { minWidth: '300px' }),
  header(FIELDS.stationOwner, 'owner', { minWidth: '160px' }),
  header(FIELDS.ownerStates, 'states', { minWidth: '160px' }),
  header(FIELDS.security, 'security'),
  header(FIELDS.government, 'government'),
  header(FIELDS.marketReported, 'updated', { minWidth: '150px' }),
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
