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

<!-- A station's market as last reported: each commodity with what the station asks and pays,
     a filter by name or category, and the goods illegal there. -->
<template>
  <section aria-labelledby="station-market">
    <h2 id="station-market" class="text-headline-small mt-8 mb-2">Market</h2>
    <p role="status" class="text-body-medium mb-2">
      {{ status }}<updated-at v-if="market" class="ms-2" :time="market.updated_at" />
    </p>
    <template v-if="market">
      <p v-if="illegal.length" class="mb-4">
        <span class="font-weight-medium">{{ FIELDS.illegalHere.label }}</span>
        <field-help :field="FIELDS.illegalHere" />: {{ illegal.join(', ') }}
      </p>
      <v-text-field
        v-if="rows.length"
        v-model="search"
        class="search-field mb-2"
        label="Find a commodity"
        :prepend-inner-icon="mdiMagnify"
        density="compact"
        clearable
        hide-details
      />
      <template v-if="rows.length">
        <columns-help :fields="HEADERS.map((h) => h.field)" />
        <v-data-table
          mobile-breakpoint="sm"
          :headers="HEADERS"
          :items="rows"
          :search="search ?? ''"
          :custom-filter="matches"
          :items-per-page="25"
          :items-per-page-options="[25, 50, 100, { value: -1, title: 'All' }]"
          density="compact"
          item-value="symbol"
          :aria-label="`Market of ${stationName}`"
        >
          <template v-for="h in HEADERS" :key="h.key" #[`header.${h.key}`]="{ column, getSortIcon }">
            <column-header :field="h.field" :sort-icon="column.sortable ? getSortIcon(column) : undefined" />
          </template>
          <template #[`item.name`]="{ item }">
            <router-link class="entity-link" :to="{ name: 'markets', query: compareQuery(item) }">{{
              item.name
            }}</router-link>
          </template>
          <template #[`item.buyPrice`]="{ item }">{{
            item.buyPrice === null ? '' : formatCredits(item.buyPrice)
          }}</template>
          <template #[`item.stock`]="{ item }">{{ item.buyPrice === null ? '' : formatCount(item.stock) }}</template>
          <template #[`item.sellPrice`]="{ item }">{{
            item.sellPrice === null ? '' : formatCredits(item.sellPrice)
          }}</template>
          <template #[`item.demand`]="{ item }">{{ item.sellPrice === null ? '' : formatCount(item.demand) }}</template>
          <template #[`item.galacticAverage`]="{ item }">{{
            item.galacticAverage === null ? '' : formatCredits(item.galacticAverage)
          }}</template>
        </v-data-table>
      </template>
    </template>
  </section>
</template>

<script setup lang="ts">
import { mdiMagnify } from '@mdi/js'
import { computed, shallowRef, watch } from 'vue'
import type { LocationQueryRaw } from 'vue-router'
import { fetchStationMarket, type StationMarket } from '@/api/markets'
import ColumnHeader from '@/components/bgs/ColumnHeader.vue'
import ColumnsHelp from '@/components/bgs/ColumnsHelp.vue'
import FieldHelp from '@/components/bgs/FieldHelp.vue'
import UpdatedAt from '@/components/bgs/UpdatedAt.vue'
import { useLatestRequest } from '@/composables/useLatestRequest'
import { FIELDS, type Field } from '@/fields'
import { formatCount } from '@/utils/bgs'
import { formatCredits } from '@/utils/markets'
import { illegalNames, marketRows, type MarketRow } from '@/utils/stationStock'

const { stationId, stationName } = defineProps<{ stationId: string; stationName: string }>()

const HEADERS: { key: keyof MarketRow; title: string; field: Field; align?: 'end' }[] = [
  { key: 'name', title: FIELDS.commodity.label, field: FIELDS.commodity },
  { key: 'category', title: FIELDS.commodityCategory.label, field: FIELDS.commodityCategory },
  { key: 'buyPrice', title: FIELDS.buyPrice.label, field: FIELDS.buyPrice, align: 'end' },
  { key: 'stock', title: FIELDS.stock.label, field: FIELDS.stock, align: 'end' },
  { key: 'sellPrice', title: FIELDS.sellPrice.label, field: FIELDS.sellPrice, align: 'end' },
  { key: 'demand', title: FIELDS.demand.label, field: FIELDS.demand, align: 'end' },
  { key: 'galacticAverage', title: FIELDS.galacticAverage.label, field: FIELDS.galacticAverage, align: 'end' },
]

const market = shallowRef<StationMarket | null>(null)
const loading = shallowRef(true)
const failed = shallowRef(false)
const search = shallowRef<string | null>('')
const requests = useLatestRequest()

watch(
  () => stationId,
  async (id) => {
    const signal = requests.start()
    loading.value = true
    failed.value = false
    market.value = null
    try {
      const answer = await fetchStationMarket(id, { signal })
      if (signal.aborted) return
      market.value = answer
    } catch {
      if (signal.aborted) return
      failed.value = true
    }
    loading.value = false
  },
  { immediate: true },
)

const rows = computed(() => (market.value ? marketRows(market.value) : []))
const illegal = computed(() => (market.value ? illegalNames(market.value) : []))

const status = computed(() => {
  if (loading.value) return 'Loading the market…'
  if (failed.value) return 'The market could not be loaded. Try again later.'
  if (!market.value) return 'No market reported in the last 30 days.'
  const selling = rows.value.filter((r) => r.buyPrice !== null).length
  const buying = rows.value.filter((r) => r.sellPrice !== null).length
  return `Sells ${String(selling)} and buys ${String(buying)} commodities, as last reported`
})

// Find by commodity name or category, ignoring case
function matches(_value: unknown, query: string, item?: { raw: MarketRow }): boolean {
  const text = query.trim().toLowerCase()
  if (!text || !item) return true
  return item.raw.name.toLowerCase().includes(text) || item.raw.category.toLowerCase().includes(text)
}

// Compare the commodity across stations on the Markets page: where to buy it when this station
// sells it, else where to sell it
function compareQuery(row: MarketRow): LocationQueryRaw {
  return row.buyPrice !== null && row.sellPrice === null
    ? { commodity: row.symbol, side: 'supply' }
    : { commodity: row.symbol }
}
</script>

<style scoped>
.search-field {
  max-width: 320px;
}
.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
</style>
