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

<!-- One history chart with its data as a table, the chart's text alternative -->
<template>
  <div class="pt-3">
    <p v-if="chart.empty" class="text-body-large">No {{ chart.title.toLowerCase() }} history in this period.</p>
    <template v-else>
      <bgs-chart :option="chart.option" :height="chart.height" :label="chart.label" />
      <details class="mt-2" @toggle="onToggle">
        <summary class="text-body-large">{{ chart.title }} as a table</summary>
        <!-- Drawn only once opened: a long period can have thousands of rows -->
        <div v-if="open" class="mt-2">
          <slot name="table">
            <v-data-table
              mobile-breakpoint="sm"
              :headers="chart.headers"
              :items="chart.rows"
              :items-per-page="-1"
              hide-default-footer
              density="compact"
            />
          </slot>
        </div>
      </details>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import BgsChart from '@/components/charts/BgsChart.vue'

export interface ChartView {
  key: string
  title: string
  empty: boolean
  option: object
  height: number
  label: string
  headers: { title: string; key: string; align?: 'start' | 'end' }[]
  rows: Record<string, string>[]
}

defineProps<{ chart: ChartView }>()
defineSlots<{ table?: () => unknown }>()

const open = ref(false)

function onToggle(event: Event) {
  open.value = event.target instanceof HTMLDetailsElement && event.target.open
}
</script>
