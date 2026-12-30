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

<!-- One chart, drawn as SVG. Loaded on demand (defineAsyncComponent), so ECharts stays out of the
     main bundle. The chart's text alternative is the data table beside it; the chart itself is
     labelled with what it shows. -->
<template>
  <v-chart
    :option="themed"
    :style="{ height: `${height}px` }"
    :init-options="{ renderer: 'svg' }"
    autoresize
    role="img"
    :aria-label="label"
    class="bgs-chart"
  />
</template>

<script setup lang="ts">
import { BarChart, BoxplotChart, CustomChart, LineChart } from 'echarts/charts'
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { use } from 'echarts/core'
import { SVGRenderer } from 'echarts/renderers'
import { computed } from 'vue'
import VChart from 'vue-echarts'

const { option, height, label } = defineProps<{ option: object; height: number; label: string }>()

use([SVGRenderer, LineChart, CustomChart, BoxplotChart, BarChart, GridComponent, LegendComponent, TooltipComponent])

// The shared builders return plain objects; aria is off because the label and the data table
// describe the chart (ECharts' own description would replace the label)
const themed = computed(() => ({ ...option, aria: { enabled: false } }))
</script>

<style scoped>
.bgs-chart {
  width: 100%;
}
</style>
