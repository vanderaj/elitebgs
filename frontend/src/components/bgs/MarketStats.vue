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

<!-- How a commodity's price compares across groups of markets (by security, government, economy,
     owner state, station type or origin): a box plot of each group's prices, and a table of the
     same figures, which is the chart's text alternative. -->
<template>
  <section aria-labelledby="market-stats" class="mb-8">
    <h2 id="market-stats" class="text-headline-small mb-2">Price comparison</h2>
    <v-select
      class="group-select"
      label="Compare by"
      :items="GROUP_BYS.map((g) => ({ title: GROUP_BY_LABELS[g], value: g }))"
      :model-value="view.groupBy"
      hide-details
      @update:model-value="(groupBy: GroupBy) => emit('change', { groupBy })"
    />
    <p role="status" class="text-body-medium my-3">{{ status }}</p>
    <template v-if="stats && rows.length">
      <market-price-chart
        v-if="rows.some((r) => r.price)"
        :groups="rows"
        :label="`${commodityName} prices by ${GROUP_BY_LABELS[stats.groupBy].toLowerCase()}, as a box plot: each box spans the middle half of the prices, the line in it is the median, and the whiskers reach the lowest and highest. The table below lists the same figures.`"
      />
      <columns-help :fields="HEADERS.map((h) => h.field)" />
      <v-data-table
        mobile-breakpoint="sm"
        :aria-label="`${commodityName} prices by ${GROUP_BY_LABELS[stats.groupBy].toLowerCase()}`"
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
        <template v-for="key in PRICE_KEYS" :key="key" #[`item.${key}`]="{ value }">{{ creditsOf(value) }}</template>
        <template #[`item.quantityMedian`]="{ value }">{{ value === undefined ? '' : formatCount(value) }}</template>
      </v-data-table>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, shallowRef, watch } from 'vue'
import { fetchMarketStats, MarketQueryError, type MarketStats } from '@/api/markets'
import ColumnHeader from '@/components/bgs/ColumnHeader.vue'
import ColumnsHelp from '@/components/bgs/ColumnsHelp.vue'
import { useLatestRequest } from '@/composables/useLatestRequest'
import { FIELDS, type Field } from '@/fields'
import { useGameNamesStore } from '@/stores/gameNames'
import { countOf, formatCount } from '@/utils/bgs'
import {
  formatCredits,
  GROUP_BY_LABELS,
  GROUP_BYS,
  type GroupBy,
  groupLabel,
  type LabelledGroup,
  type MarketView,
  statsQuery,
} from '@/utils/markets'

const { view, commodityName } = defineProps<{ view: MarketView; commodityName: string }>()
const emit = defineEmits<{ change: [Partial<MarketView>] }>()

const MarketPriceChart = defineAsyncComponent(() => import('@/components/charts/MarketPriceChart.vue'))

const names = useGameNamesStore()
const stats = shallowRef<MarketStats | null>(null)
const loading = shallowRef(false)
const failure = shallowRef<string | null>(null)
const requests = useLatestRequest()

watch(
  () => JSON.stringify(statsQuery(view)),
  async () => {
    const query = statsQuery(view)
    if (!query) return
    const signal = requests.start()
    loading.value = true
    failure.value = null
    try {
      const answer = await fetchMarketStats(query, { signal })
      if (signal.aborted) return
      stats.value = answer
    } catch (err) {
      if (signal.aborted) return
      stats.value = null
      failure.value =
        err instanceof MarketQueryError ? err.message : 'The comparison could not be loaded. Try again later.'
    }
    loading.value = false
  },
  { immediate: true },
)

interface Row extends LabelledGroup {
  lowest?: number
  lowerQuartile?: number
  median?: number
  upperQuartile?: number
  highest?: number
  quantityMedian?: number
}

const rows = computed((): Row[] => {
  const answer = stats.value
  if (!answer) return []
  return answer.groups.map((g) => ({
    ...g,
    label: groupLabel(answer.groupBy, g.value, (kind, value) => names.name(kind, value)),
    lowest: g.price?.min,
    lowerQuartile: g.price?.p25,
    median: g.price?.median,
    upperQuartile: g.price?.p75,
    highest: g.price?.max,
    quantityMedian: g.quantity?.median,
  }))
})

const status = computed(() => {
  if (loading.value && !stats.value) return 'Loading the comparison…'
  if (failure.value) return failure.value
  const answer = stats.value
  if (!answer) return ''
  const days = answer.maxAge === 1 ? 'day' : `${String(answer.maxAge)} days`
  if (!answer.markets) return `No market matching the filters was reported in the last ${days}.`
  const trading = answer.groups.reduce((sum, g) => sum + g.trading, 0)
  const verb = answer.side === 'demand' ? 'buy' : 'sell'
  // By state, a market is counted in each of its owner's states, so the groups can add up to more
  const counted = answer.groupBy === 'state' ? ' (a market is counted once for each of its owner’s states)' : ''
  return `${countOf(answer.markets, 'market')} reported in the last ${days}; ${formatCount(trading)} of them ${verb} ${commodityName}${counted}.`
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
  header(FIELDS.marketGroup, 'label'),
  header(FIELDS.marketCount, 'markets', 'end'),
  header(FIELDS.trading, 'trading', 'end'),
  header(FIELDS.priceLowest, 'lowest', 'end'),
  header(FIELDS.priceLowerQuartile, 'lowerQuartile', 'end'),
  header(FIELDS.priceMedian, 'median', 'end'),
  header(FIELDS.priceUpperQuartile, 'upperQuartile', 'end'),
  header(FIELDS.priceHighest, 'highest', 'end'),
  header(FIELDS.quantityMedian, 'quantityMedian', 'end'),
]
const PRICE_KEYS = ['lowest', 'lowerQuartile', 'median', 'upperQuartile', 'highest'] as const

function creditsOf(value: number | undefined): string {
  return value === undefined ? '' : formatCredits(value)
}
</script>

<style scoped>
.group-select {
  max-width: 320px;
}
</style>
