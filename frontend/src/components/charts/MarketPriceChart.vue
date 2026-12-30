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

<!-- Each group's price range for a commodity, as a box plot. The table beside it in
     MarketStats is its text alternative. Loaded on demand, so ECharts stays out of the main bundle. -->
<template>
  <bgs-chart :option="option" :height="height" :label="label" />
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useTheme } from 'vuetify'
import BgsChart from '@/components/charts/BgsChart.vue'
import { chartTheme } from '@/components/charts/chartTheme'
import { type LabelledGroup, priceRangeOption } from '@/utils/markets'

const { groups, label } = defineProps<{ groups: LabelledGroup[]; label: string }>()
const vuetifyTheme = useTheme()

const option = computed(() =>
  priceRangeOption(
    groups,
    chartTheme(vuetifyTheme.current.value.dark, 'transparent'),
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  ),
)

// Room for each box, plus the axis
const height = computed(() => 72 + 44 * groups.filter((g) => g.price).length)
</script>
