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

<!-- One row's influence over the history charts' window, drawn small in the presence table. The
     line is hidden from screen readers; a sentence says what it shows -->
<template>
  <span v-if="drawn" class="sparkline">
    <svg
      :viewBox="`0 0 ${WIDTH} ${HEIGHT}`"
      :width="WIDTH"
      :height="HEIGHT"
      aria-hidden="true"
      focusable="false"
      class="sparkline__svg"
    >
      <path :d="drawn.path" class="sparkline__line" />
      <circle :cx="drawn.end.x" :cy="drawn.end.y" r="2.5" class="sparkline__end" />
    </svg>
    <span class="d-sr-only">{{ sparklineSummary(drawn, period) }}</span>
  </span>
</template>

<script setup lang="ts">
import type { Line } from '@charts'
import { computed } from 'vue'
import { sparkline, sparklineSummary } from '@/utils/sparkline'

const { points, timeMin, timeMax, period } = defineProps<{
  points: Line['points']
  timeMin: number
  timeMax: number
  period: string
}>()

const WIDTH = 96
const HEIGHT = 24

const drawn = computed(() => sparkline(points, { timeMin, timeMax, width: WIDTH, height: HEIGHT }))
</script>

<style scoped>
.sparkline {
  display: block;
  margin-inline-start: auto;
  width: 96px;
}

.sparkline__svg {
  display: block;
  overflow: visible;
}

/* The site's orange: at least 3:1 against the surface in both themes */
.sparkline__line {
  fill: none;
  stroke: rgb(var(--v-theme-primary));
  stroke-width: 1.5;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.sparkline__end {
  fill: rgb(var(--v-theme-primary));
}
</style>
