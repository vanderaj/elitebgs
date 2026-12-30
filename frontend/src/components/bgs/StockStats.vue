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

<!-- How often stations sell the chosen modules or ships, by group (security, government, economy,
     owner state, station type or origin): a bar of each group's share, and a table of the same
     figures, which is the chart's text alternative. -->
<template>
  <section aria-labelledby="stock-stats" class="mb-8">
    <h2 id="stock-stats" class="text-headline-small mb-2">Availability</h2>
    <v-select
      class="group-select"
      label="Compare by"
      :items="GROUP_BYS.map((g) => ({ title: STOCK_GROUP_BY_LABELS[g], value: g }))"
      :model-value="view.groupBy"
      hide-details
      @update:model-value="(groupBy: GroupBy) => emit('change', { groupBy })"
    />
    <p role="status" class="text-body-medium my-3">{{ status }}</p>
    <template v-if="stats && rows.length">
      <availability-chart
        v-if="rows.some((r) => r.stations > 0)"
        :groups="rows"
        :label="`Share of stations selling ${itemNames} by ${STOCK_GROUP_BY_LABELS[stats.groupBy].toLowerCase()}, as bars. The table below lists the same figures.`"
      />
      <columns-help :fields="HEADERS.map((h) => h.field)" />
      <v-data-table
        mobile-breakpoint="sm"
        :aria-label="`Stations selling ${itemNames} by ${STOCK_GROUP_BY_LABELS[stats.groupBy].toLowerCase()}`"
        :headers="HEADERS"
        :items="rows"
        :items-per-page="-1"
        density="compact"
        item-value="value"
        hide-default-footer
      >
        <template v-for="h in HEADERS" :key="h.key" #[`header.${h.key}`]="{ column, getSortIcon }">
          <column-header :field="h.field" :sort-icon="column.sortable ? getSortIcon(column) : undefined" />
        </template>
        <template #[`item.stations`]="{ value }">{{ formatCount(value) }}</template>
        <template #[`item.selling`]="{ value }">{{ formatCount(value) }}</template>
      </v-data-table>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, shallowRef, watch } from 'vue'
import { MarketQueryError } from '@/api/markets'
import { fetchOutfittingStats, fetchShipyardStats, type StockStats } from '@/api/outfitting'
import ColumnHeader from '@/components/bgs/ColumnHeader.vue'
import ColumnsHelp from '@/components/bgs/ColumnsHelp.vue'
import { useLatestRequest } from '@/composables/useLatestRequest'
import { FIELDS, type Field } from '@/fields'
import { useGameNamesStore } from '@/stores/gameNames'
import { countOf, formatCount } from '@/utils/bgs'
import {
  formatShare,
  type LabelledStockGroup,
  STOCK_GROUP_BY_LABELS,
  stockStatsQuery,
  type StockView,
} from '@/utils/outfitting'
import { GROUP_BYS, type GroupBy, groupLabel } from '@/utils/stationFilters'

const { view, itemNames } = defineProps<{ view: StockView; itemNames: string }>()
const emit = defineEmits<{ change: [Partial<StockView>] }>()

const AvailabilityChart = defineAsyncComponent(() => import('@/components/charts/AvailabilityChart.vue'))

const names = useGameNamesStore()
const stats = shallowRef<StockStats | null>(null)
const loading = shallowRef(false)
const failure = shallowRef<string | null>(null)
const requests = useLatestRequest()

watch(
  () => JSON.stringify([view.kind, stockStatsQuery(view)]),
  async () => {
    const request = stockStatsQuery(view)
    if (!request) return
    const { items, ...query } = request
    const signal = requests.start()
    loading.value = true
    failure.value = null
    try {
      const answer =
        view.kind === 'modules'
          ? await fetchOutfittingStats({ ...query, module: items }, { signal })
          : await fetchShipyardStats({ ...query, ship: items }, { signal })
      if (signal.aborted) return
      stats.value = answer
    } catch (err) {
      if (signal.aborted) return
      stats.value = null
      failure.value =
        err instanceof MarketQueryError ? err.message : 'The availability could not be loaded. Try again later.'
    }
    loading.value = false
  },
  { immediate: true },
)

interface Row extends LabelledStockGroup {
  share: string
}

const rows = computed((): Row[] => {
  const answer = stats.value
  if (!answer) return []
  return answer.groups.map((g) => ({
    ...g,
    label: groupLabel(answer.groupBy, g.value, (kind, value) => names.name(kind, value), 'All stations'),
    share: formatShare(g.selling, g.stations),
  }))
})

const status = computed(() => {
  if (loading.value && !stats.value) return 'Loading the availability…'
  if (failure.value) return failure.value
  const answer = stats.value
  if (!answer) return ''
  const days = answer.maxAge === 1 ? 'day' : `${String(answer.maxAge)} days`
  const what = view.kind === 'modules' ? 'outfitting' : 'shipyard'
  if (!answer.stations) return `No station matching the filters reported its ${what} in the last ${days}.`
  const selling = answer.groups.reduce((sum, g) => sum + g.selling, 0)
  // By state, a station is counted in each of its owner's states, so the groups can add up to more
  const counted = answer.groupBy === 'state' ? ' (a station is counted once for each of its owner’s states)' : ''
  return `${countOf(answer.stations, 'station')} reported their ${what} in the last ${days}; ${formatCount(selling)} of them sell ${itemNames}${counted}.`
})

interface Header {
  title: string
  field: Field
  key: string
  align?: 'end'
}

function header(field: Field, key: string, align?: 'end'): Header {
  return align ? { title: field.label, field, key, align } : { title: field.label, field, key }
}

const HEADERS: Header[] = [
  header(FIELDS.stockGroup, 'label'),
  header(FIELDS.stationsReported, 'stations', 'end'),
  header(FIELDS.selling, 'selling', 'end'),
  header(FIELDS.sellingShare, 'share', 'end'),
]
</script>

<style scoped>
.group-select {
  max-width: 320px;
}
</style>
