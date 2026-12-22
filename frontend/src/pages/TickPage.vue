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
  <v-container>
    <h1 class="text-headline-large mb-4">Tick</h1>
    <p class="text-body-large mb-6">
      The tick is when the background simulation updates influence and states. Elite BGS records each one from
      <a
        class="text-secondary text-decoration-underline"
        href="https://tick.edcd.io/"
        target="_blank"
        rel="noopener noreferrer"
        >tick.edcd.io</a
      >.
    </p>

    <v-alert v-if="ticks.overdue && ticks.current" type="warning" variant="tonal" class="mb-6">
      No tick for {{ ticks.hoursSinceTick }} hours: the last was at {{ formatUtcDateTime(ticks.current.time) }} UTC. The
      simulation sometimes misses a day; until it ticks, influence and states stay as they are.
    </v-alert>

    <h2 class="text-headline-small mb-4">Ticks by date</h2>
    <v-row>
      <v-col cols="12" sm="6" md="3">
        <v-text-field v-model="from" type="date" label="From (UTC)" :max="today" density="compact" @change="load" />
      </v-col>
      <v-col cols="12" sm="6" md="3">
        <v-text-field v-model="to" type="date" label="To (UTC)" :max="today" density="compact" @change="load" />
      </v-col>
    </v-row>

    <p class="text-body-medium mb-2" role="status">{{ status }}</p>
    <tick-chart v-if="ticks.history.length" :ticks="ticks.history" class="mb-4" />
    <v-data-table
      mobile-breakpoint="sm"
      :headers="HEADERS"
      :items="rows"
      :loading="ticks.historyLoading"
      :items-per-page="10"
      density="compact"
      item-value="id"
      no-data-text="No ticks in these dates"
    >
      <template #loading><loading-outline shape="table" /></template>
      <template #headers="{ columns }">
        <tr>
          <th v-for="column in columns" :key="column.key ?? ''" scope="col">{{ column.title }}</th>
        </tr>
      </template>
    </v-data-table>
  </v-container>
</template>

<script setup lang="ts">
import LoadingOutline from '@/components/LoadingOutline.vue'
import { useHead } from '@unhead/vue'
import { computed, defineAsyncComponent, onMounted, ref } from 'vue'
import { useTicksStore } from '@/stores/ticks'
import { formatLocalDateTime, formatUtcDateTime, toDateInput, utcDayRange } from '@/utils/time'

useHead({ title: 'Tick' })

// The chart loads ECharts, so it comes in its own chunk
const TickChart = defineAsyncComponent(() => import('@/components/charts/TickChart.vue'))

const ticks = useTicksStore()
const DAY = 86_400_000
const today = toDateInput(Date.now())
const from = ref(toDateInput(Date.now() - 10 * DAY))
const to = ref(today)

const HEADERS = [
  { title: 'Tick (UTC)', key: 'time', sortable: false },
  { title: 'Tick (your time)', key: 'local', sortable: false },
  { title: 'Recorded (UTC)', key: 'recorded', sortable: false },
]

const rows = computed(() =>
  ticks.history.map((tick) => ({
    id: tick._id,
    time: formatUtcDateTime(tick.time),
    local: formatLocalDateTime(tick.time),
    recorded: formatUtcDateTime(tick.updated_at),
  })),
)

// Announced to screen readers when the table changes (role="status")
const status = computed(() => {
  if (ticks.historyLoading) return 'Loading ticks…'
  if (ticks.historyFailed) return 'The ticks could not be loaded. Try again later.'
  const n = ticks.history.length
  return `${n} ${n === 1 ? 'tick' : 'ticks'} from ${from.value} to ${to.value}`
})

function load() {
  if (!from.value || !to.value) return
  const { timeMin, timeMax } = utcDayRange(from.value, to.value)
  void ticks.loadHistory(timeMin, timeMax)
}

onMounted(load)
</script>
