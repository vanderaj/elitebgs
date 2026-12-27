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

<!-- A system's or faction's history over the last few days, or between two dates typed or picked
     (upstream #220): influence, state, active, pending and recovering states, and (for a system) happiness, each as
     a chart with the same data as a table -->
<template>
  <section :aria-labelledby="headingId">
    <div class="d-flex flex-wrap align-center justify-space-between ga-4 mb-2">
      <component :is="headingTag" :id="headingId" class="text-headline-small">{{ heading }}</component>
      <v-btn-toggle
        v-model="period"
        mandatory
        divided
        variant="outlined"
        density="comfortable"
        color="primary"
        :aria-label="`${heading}: period`"
      >
        <v-btn v-for="option in DAY_OPTIONS" :key="option" :value="option">{{ option }} days</v-btn>
        <v-btn value="custom">Custom</v-btn>
      </v-btn-toggle>
    </div>
    <v-row v-if="period === 'custom'" dense class="mb-1">
      <v-col cols="12" sm="6" md="3">
        <v-text-field v-model="from" type="date" label="From (UTC)" :max="today" density="compact" hide-details />
      </v-col>
      <v-col cols="12" sm="6" md="3">
        <v-text-field v-model="to" type="date" label="To (UTC)" :max="today" density="compact" hide-details />
      </v-col>
    </v-row>
    <p role="status" class="text-body-medium mb-2">{{ status }}</p>
    <loading-outline v-if="loading" shape="chart" />
    <v-btn
      v-if="history && !only && recordCount > 0"
      variant="text"
      color="primary"
      :prepend-icon="mdiDownload"
      class="mb-2"
      @click="downloadCsv"
    >
      Download every change (CSV)
    </v-btn>
    <div v-if="history && !only && seriesTotal > LIMITS[0]" class="d-flex flex-wrap align-center ga-3 mb-2">
      <v-btn-toggle
        v-model="limit"
        mandatory
        divided
        variant="outlined"
        density="compact"
        color="primary"
        :aria-label="`${rowNoun}s in the charts`"
      >
        <v-btn v-for="option in LIMITS" :key="option" :value="option">Top {{ option }}</v-btn>
        <v-btn value="all">All</v-btn>
      </v-btn-toggle>
      <span class="text-body-medium">{{ limitText }}</span>
    </div>
    <template v-if="history && !only">
      <v-tabs v-model="tab" show-arrows color="primary">
        <v-tab v-for="chart in charts" :key="chart.key" :value="chart.key">{{ chart.title }}</v-tab>
      </v-tabs>
      <v-tabs-window v-model="tab">
        <v-tabs-window-item v-for="chart in charts" :key="chart.key" :value="chart.key">
          <history-chart :chart="chart">
            <template v-if="chart.key === 'influence'" #table>
              <influence-tables v-if="systemTable" :system="systemTable" />
              <influence-tables v-else-if="factionSummary" :faction="factionSummary" />
            </template>
          </history-chart>
        </v-tabs-window-item>
      </v-tabs-window>
    </template>
    <history-chart v-else-if="history && charts[0]" :chart="charts[0]" />
  </section>
</template>

<script setup lang="ts">
import {
  factionCsvRecords,
  factionInfluence,
  factionTickSummary,
  factionTimeline,
  type FactionHistory,
  formatUtc,
  historyCsv,
  influenceOption,
  type Line,
  systemCsvRecords,
  systemInfluence,
  systemTickTable,
  systemTimeline,
  type SystemHistory,
  type Timeline,
  type TimelineKind,
  tickSpans,
  timelineHeight,
  timelineOption,
  topSeries,
} from '@charts'
import { mdiDownload } from '@mdi/js'
import { computed, ref, shallowRef, watch } from 'vue'
import { useTheme } from 'vuetify'
import { fetchFactionHistory, fetchSystemHistory, fetchTickTimes } from '@/api/entities'
import LoadingOutline from '@/components/LoadingOutline.vue'
import { chartTheme } from '@/components/charts/chartTheme'
import HistoryChart, { type ChartView } from '@/components/charts/HistoryChart.vue'
import InfluenceTables from '@/components/charts/InfluenceTables.vue'
import { useLatestRequest } from '@/composables/useLatestRequest'
import { useGameNamesStore } from '@/stores/gameNames'
import { formatInfluence } from '@/utils/bgs'
import type { InfluenceLines } from '@/utils/sparkline'
import { toDateInput, utcDayRange } from '@/utils/time'

const {
  kind,
  id,
  heading = 'History',
  headingTag = 'h2',
  name = undefined,
  only = undefined,
  initialDays = 10,
  hiddenSystems = [],
} = defineProps<{
  kind: 'systems' | 'factions'
  id: string
  heading?: string
  headingTag?: 'h2' | 'h3'
  // The system's or faction's name, for the CSV file's name
  name?: string
  // Only the influence chart (the home page's panels)
  only?: 'influence'
  // The period shown at first; read once, when the charts open
  initialDays?: number
  // A faction's systems to leave out (by name): those the user hides of a faction they monitor
  hiddenSystems?: string[]
}>()

const emit = defineEmits<{
  /** every row's influence line in the window shown, for the table's sparklines; null when none */
  influence: [lines: InfluenceLines | null]
}>()

const DAY_OPTIONS = [7, 10, 30]
// How many lines or rows the charts show at most: a faction in 1,000+ systems is unreadable as one
// chart. The ones with the highest latest influence are kept; the tables keep every one.
const LIMITS = [10, 25] as const
const DAY = 24 * 60 * 60 * 1000

const names = useGameNamesStore()
const vuetifyTheme = useTheme()
const headingId = computed(() => `history-${kind}-${id}`)
// A preset number of days up to now, or 'custom': the dates in `from` and `to`. They start from
// initialDays once; after that they are the reader's choice.
const startDays = initialDays // eslint-disable-line vue/no-setup-props-reactivity-loss -- read once on purpose
const period = ref<number | 'custom'>(startDays)
const today = toDateInput(Date.now())
const from = ref(toDateInput(Date.now() - (startDays - 1) * DAY))
const to = ref(today)
const tab = ref('influence')
const limit = ref<(typeof LIMITS)[number] | 'all'>(LIMITS[0])

/** The window asked for; `live` when it runs to now, so open states last until "Now" */
function windowOf(): { timeMin: number; timeMax: number; live: boolean } {
  const now = Date.now()
  if (period.value !== 'custom') return { timeMin: now - period.value * DAY, timeMax: now, live: true }
  const range = utcDayRange(from.value || today, to.value || today, now)
  return { ...range, live: range.timeMax === now }
}

const loaded = shallowRef<SystemHistory | FactionHistory | null>(null)
// What the charts, tables and CSV show: the history loaded, without the systems the user hides
const history = computed(() => {
  const found = loaded.value
  if (!found || kind !== 'factions' || !hiddenSystems.length) return found
  const hidden = new Set(hiddenSystems)
  const faction = found as FactionHistory
  return {
    ...faction,
    history: faction.history?.filter((entry) => !hidden.has(entry.system)),
    faction_presence: faction.faction_presence?.filter((p) => !hidden.has(p.system_name)),
  }
})
// The ticks from a little before the window to its end: the first span starts at the tick before it
const tickTimes = shallowRef<number[]>([])
const loading = ref(false)
// 'too-long': the API refused the window (more history than it returns at once)
const failed = ref<false | 'error' | 'too-long'>(false)
// The window shown: where open states end, and whether that is "Now"
const shown = ref({ timeMin: 0, timeMax: Date.now(), live: true })

const requests = useLatestRequest()
watch(
  () => [id, period.value, from.value, to.value] as const,
  async ([id]) => {
    const signal = requests.start()
    loading.value = true
    const range = windowOf()
    try {
      const window = { timeMin: range.timeMin, timeMax: range.timeMax, signal }
      // Without ticks the tables still work, as one span: never fail the history for them
      const ticks = fetchTickTimes({ ...window, timeMin: range.timeMin - 2 * DAY }).catch(() => [])
      const found = kind === 'systems' ? await fetchSystemHistory(id, window) : await fetchFactionHistory(id, window)
      const times = await ticks
      if (signal.aborted) return
      loaded.value = found
      tickTimes.value = times
      shown.value = range
      failed.value = false
    } catch (err) {
      if (!signal.aborted) failed.value = err instanceof Error && err.message.endsWith(': 400') ? 'too-long' : 'error'
    } finally {
      if (!signal.aborted) loading.value = false
    }
  },
  { immediate: true },
)

// The table beside the charts draws each row's line from the same history: no second request
watch([history, failed], ([found, fail]) => {
  if (fail || !found) return emit('influence', null)
  const lines = kind === 'systems' ? systemInfluence(found) : factionInfluence(found as FactionHistory)
  emit('influence', { lines, timeMin: shown.value.timeMin, timeMax: shown.value.timeMax, period: periodText.value })
})

/** "over the last 10 days" or "from <date> to <date>", for the status and chart descriptions */
const periodText = computed(() =>
  period.value === 'custom'
    ? `from ${formatUtc(shown.value.timeMin)} to ${formatUtc(shown.value.timeMax)}`
    : `over the last ${String(period.value)} days`,
)

const status = computed(() => {
  if (failed.value === 'too-long')
    return 'There is too much history in that period to show at once. Choose a shorter one.'
  if (failed.value) return 'Could not load the history. Try again later.'
  if (loading.value) return 'Loading the history…'
  const window =
    period.value === 'custom'
      ? `From ${formatUtc(shown.value.timeMin)} to ${formatUtc(shown.value.timeMax)}.`
      : `The last ${String(period.value)} days, to ${formatUtc(shown.value.timeMax)}.`
  // Say so when the records start well into the period, so a short line isn't read as all there is.
  // A record from before the period (carried in) gives the value at its start.
  const first = firstRecord.value
  if (first !== undefined && first < shown.value.timeMin) {
    return `${window} Lines start with the last value recorded before the period.`
  }
  return first !== undefined && first - shown.value.timeMin > DAY / 2
    ? `${window} The first record in this period is from ${formatUtc(first)}.`
    : window
})

function recordsOf(h: SystemHistory | FactionHistory): { updated_at: string }[] {
  return kind === 'systems' ? ((h as SystemHistory).faction_history ?? []) : ((h as FactionHistory).history ?? [])
}

const recordCount = computed(() => (history.value ? recordsOf(history.value).length : 0))

const firstRecord = computed(() => {
  const times = history.value ? recordsOf(history.value).map((r) => Date.parse(r.updated_at)) : []
  return times.length ? Math.min(...times) : undefined
})

const spans = computed(() => tickSpans(tickTimes.value, shown.value.timeMin, shown.value.timeMax))
const systemTable = computed(() =>
  kind === 'systems' && history.value ? systemTickTable(history.value, spans.value) : undefined,
)
const factionSummary = computed(() =>
  kind === 'factions' && history.value ? factionTickSummary(history.value as FactionHistory, spans.value) : undefined,
)

function downloadCsv() {
  const h = history.value
  if (!h) return
  const records = kind === 'systems' ? systemCsvRecords(h) : factionCsvRecords(h as FactionHistory)
  const csv = historyCsv(records, {
    rowTitle: kind === 'systems' ? 'Faction' : 'System',
    label: (state) => names.name('state', state),
  })
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = csvFilename()
  link.click()
  URL.revokeObjectURL(url)
}

/** "lave-influence-2026-12-12-to-2026-12-21.csv": the name reduced to safe characters */
function csvFilename(): string {
  const base = (name ?? kind.slice(0, -1))
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-|-$/g, '')
  const dates = `${toDateInput(shown.value.timeMin)}-to-${toDateInput(shown.value.timeMax)}`
  return `${base || kind.slice(0, -1)}-influence-${dates}.csv`
}

function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
function narrow() {
  return window.matchMedia('(max-width: 599px)').matches
}
const options = computed(() => ({
  theme: chartTheme(vuetifyTheme.current.value.dark, 'transparent'),
  animation: !reducedMotion(),
  window: { min: shown.value.timeMin, max: shown.value.timeMax },
}))

const rowNoun = computed(() => (kind === 'systems' ? 'Faction' : 'System'))

/** The history the charts draw: only the rows within the limit */
const charted = computed(() => {
  const h = history.value
  if (!h) return { history: null, total: 0, shown: 0 }
  const max = limit.value === 'all' ? Infinity : limit.value
  if (kind === 'systems') {
    const top = topSeries((h as SystemHistory).faction_history ?? [], (r) => r.faction_name, max)
    return { history: { ...h, faction_history: top.records }, total: top.total, shown: top.shown }
  }
  const top = topSeries((h as FactionHistory).history ?? [], (r) => r.system, max)
  return { history: { ...h, history: top.records }, total: top.total, shown: top.shown }
})
const seriesTotal = computed(() => charted.value.total)
/** The end of each chart's description: what the chart leaves out, the table has */
const tableNote = computed(() => {
  const { total, shown } = charted.value
  return shown < total
    ? `It shows the ${String(shown)} ${rowNoun.value.toLowerCase()}s with the highest influence; the table below has all ${total.toLocaleString('en')}.`
    : 'The table below has the same data.'
})
const limitText = computed(() => {
  const { total, shown } = charted.value
  const noun = `${rowNoun.value.toLowerCase()}s`
  return shown < total
    ? `The charts show the ${String(shown)} of ${total.toLocaleString('en')} ${noun} with the highest influence; the tables list them all.`
    : `The charts show all ${total.toLocaleString('en')} ${noun}.`
})

// `drawn` is what the chart shows (within the limit); `all` gives the table every row
function influenceView(drawn: Line[], all: Line[]): ChartView {
  const rows = all.flatMap((line) => {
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
    option: influenceOption(drawn, options.value),
    height: 380,
    label: `Influence of each ${rowNoun.value.toLowerCase()} ${periodText.value}, as a line chart. ${tableNote.value}`,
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

// `drawn` is what the chart shows (within the limit); `all` gives the table every row
function timelineView(drawn: Timeline, all: Timeline, spec: (typeof TIMELINES)[number]): ChartView {
  const label = (value: string) => names.name(spec.names, value)
  return {
    key: spec.key,
    title: spec.title,
    empty: all.periods.length === 0,
    option: timelineOption(drawn, label, { ...options.value, labelWidth: narrow() ? 110 : 180 }),
    height: timelineHeight(drawn),
    label: `${spec.title} of each ${rowNoun.value.toLowerCase()} ${periodText.value}, as bars along time. ${tableNote.value}`,
    headers: [
      { title: rowNoun.value, key: 'row' },
      { title: spec.title === 'Happiness' ? 'Happiness' : 'State', key: 'value' },
      { title: 'From', key: 'from' },
      { title: 'To', key: 'to' },
    ],
    rows: all.periods.map((p) => ({
      row: p.row,
      value: label(p.value),
      from: formatUtc(p.start),
      to: shown.value.live && p.end === shown.value.timeMax ? 'Now' : formatUtc(p.end),
    })),
  }
}

const charts = computed((): ChartView[] => {
  const all = history.value
  const drawn = charted.value.history
  if (!all || !drawn) return []
  const isSystem = kind === 'systems'
  const linesOf = (h: SystemHistory | FactionHistory) =>
    isSystem ? systemInfluence(h) : factionInfluence(h as FactionHistory)
  const views = [influenceView(linesOf(drawn), linesOf(all))]
  if (only) return views
  const end = shown.value.timeMax
  for (const spec of TIMELINES) {
    // Happiness matters little to the BGS now: shown for a system's factions only
    if (spec.key === 'happiness' && !isSystem) continue
    const timelineOf = (h: SystemHistory | FactionHistory) =>
      isSystem ? systemTimeline(h, spec.key, end) : factionTimeline(h as FactionHistory, spec.key, end)
    views.push(timelineView(timelineOf(drawn), timelineOf(all), spec))
  }
  return views
})
</script>
