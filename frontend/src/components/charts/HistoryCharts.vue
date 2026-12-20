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

<!-- A system's or faction's history over the last few days: influence, state, active, pending and
     recovering states, and happiness, each as a chart with the same data as a table -->
<template>
  <section :aria-labelledby="headingId">
    <div class="d-flex flex-wrap align-center justify-space-between ga-4 mb-2">
      <component :is="headingTag" :id="headingId" class="text-headline-small">{{ heading }}</component>
      <v-btn-toggle
        v-model="days"
        mandatory
        divided
        variant="outlined"
        density="comfortable"
        color="primary"
        :aria-label="`${heading}: period`"
      >
        <v-btn v-for="option in DAY_OPTIONS" :key="option" :value="option">{{ option }} days</v-btn>
      </v-btn-toggle>
    </div>
    <p role="status" class="text-body-medium mb-2">{{ status }}</p>
    <template v-if="history && !only">
      <v-tabs v-model="tab" show-arrows color="primary">
        <v-tab v-for="chart in charts" :key="chart.key" :value="chart.key">{{ chart.title }}</v-tab>
      </v-tabs>
      <v-tabs-window v-model="tab">
        <v-tabs-window-item v-for="chart in charts" :key="chart.key" :value="chart.key">
          <history-chart :chart="chart" />
        </v-tabs-window-item>
      </v-tabs-window>
    </template>
    <history-chart v-else-if="history && charts[0]" :chart="charts[0]" />
  </section>
</template>

<script setup lang="ts">
import {
  factionInfluence,
  factionTimeline,
  type FactionHistory,
  formatUtc,
  influenceOption,
  type Line,
  systemInfluence,
  systemTimeline,
  type SystemHistory,
  type Timeline,
  type TimelineKind,
  timelineHeight,
  timelineOption,
} from '@charts'
import { computed, ref, shallowRef, watch } from 'vue'
import { useTheme } from 'vuetify'
import { fetchFactionHistory, fetchSystemHistory } from '@/api/entities'
import { chartTheme } from '@/components/charts/chartTheme'
import HistoryChart, { type ChartView } from '@/components/charts/HistoryChart.vue'
import { useGameNamesStore } from '@/stores/gameNames'
import { formatInfluence } from '@/utils/bgs'

const props = withDefaults(
  defineProps<{
    kind: 'systems' | 'factions'
    id: string
    name: string
    heading?: string
    headingTag?: 'h2' | 'h3'
    // Only the influence chart (the home page's panels)
    only?: 'influence'
    initialDays?: number
  }>(),
  { heading: 'History', headingTag: 'h2', only: undefined, initialDays: 10 },
)

const DAY_OPTIONS = [7, 10, 30]
const DAY = 24 * 60 * 60 * 1000

const names = useGameNamesStore()
const vuetifyTheme = useTheme()
const headingId = computed(() => `history-${props.kind}-${props.id}`)
const days = ref(props.initialDays)
const tab = ref('influence')

const history = shallowRef<SystemHistory | FactionHistory | null>(null)
const loading = ref(false)
const failed = ref(false)
const now = ref(Date.now())

let latest = 0
watch(
  () => [props.id, days.value] as const,
  async ([id, span]) => {
    const mine = ++latest
    loading.value = true
    const end = Date.now()
    try {
      const found =
        props.kind === 'systems'
          ? await fetchSystemHistory(id, end - span * DAY, end)
          : await fetchFactionHistory(id, end - span * DAY, end)
      if (mine !== latest) return
      history.value = found
      now.value = end
      failed.value = false
    } catch {
      if (mine === latest) failed.value = true
    } finally {
      if (mine === latest) loading.value = false
    }
  },
  { immediate: true },
)

const status = computed(() => {
  if (failed.value) return 'Could not load the history. Try again later.'
  if (loading.value) return 'Loading the history…'
  return `The last ${days.value} days, to ${formatUtc(now.value)}.`
})

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const narrow = () => window.matchMedia('(max-width: 599px)').matches
const options = computed(() => ({
  theme: chartTheme(vuetifyTheme.current.value.dark, 'transparent'),
  animation: !reducedMotion(),
}))

const rowNoun = computed(() => (props.kind === 'systems' ? 'Faction' : 'System'))

const influenceView = (lines: Line[]): ChartView => {
  const rows = lines.flatMap((line) => {
    const values = line.points.filter((p): p is [number, number] => p[1] !== null)
    const first = values[0]
    const last = values.at(-1)
    if (!first || !last) return []
    return [
      {
        name: line.name,
        first: formatInfluence(first[1] / 100),
        latest: formatInfluence(last[1] / 100),
        change: `${last[1] - first[1] >= 0 ? '+' : ''}${(last[1] - first[1]).toFixed(2)} points`,
      },
    ]
  })
  return {
    key: 'influence',
    title: 'Influence',
    empty: rows.length === 0,
    option: influenceOption(lines, options.value),
    height: 380,
    label: `Influence of each ${rowNoun.value.toLowerCase()} over the last ${days.value} days, as a line chart. The table below has the same data.`,
    headers: [
      { title: rowNoun.value, key: 'name' },
      { title: 'At the start', key: 'first', align: 'end' as const },
      { title: 'Latest', key: 'latest', align: 'end' as const },
      { title: 'Change', key: 'change', align: 'end' as const },
    ],
    rows,
  }
}

const TIMELINES: { key: TimelineKind; title: string; names: 'state' | 'happiness' }[] = [
  { key: 'state', title: 'State', names: 'state' },
  { key: 'active', title: 'Active states', names: 'state' },
  { key: 'pending', title: 'Pending states', names: 'state' },
  { key: 'recovering', title: 'Recovering states', names: 'state' },
  { key: 'happiness', title: 'Happiness', names: 'happiness' },
]

const timelineView = (timeline: Timeline, spec: (typeof TIMELINES)[number]): ChartView => {
  const label = (value: string) => names.name(spec.names, value)
  return {
    key: spec.key,
    title: spec.title,
    empty: timeline.periods.length === 0,
    option: timelineOption(timeline, label, { ...options.value, labelWidth: narrow() ? 110 : 180 }),
    height: timelineHeight(timeline),
    label: `${spec.title} of each ${rowNoun.value.toLowerCase()} over the last ${days.value} days, as bars along time. The table below has the same data.`,
    headers: [
      { title: rowNoun.value, key: 'row' },
      { title: spec.title === 'Happiness' ? 'Happiness' : 'State', key: 'value' },
      { title: 'From', key: 'from' },
      { title: 'To', key: 'to' },
    ],
    rows: timeline.periods.map((p) => ({
      row: p.row,
      value: label(p.value),
      from: formatUtc(p.start),
      to: p.end === now.value ? 'Now' : formatUtc(p.end),
    })),
  }
}

const charts = computed((): ChartView[] => {
  const h = history.value
  if (!h) return []
  const isSystem = props.kind === 'systems'
  const lines = isSystem ? systemInfluence(h) : factionInfluence(h as FactionHistory)
  const views = [influenceView(lines)]
  if (props.only) return views
  for (const spec of TIMELINES) {
    const timeline = isSystem
      ? systemTimeline(h, spec.key, now.value)
      : factionTimeline(h as FactionHistory, spec.key, now.value)
    views.push(timelineView(timeline, spec))
  }
  return views
})
</script>
