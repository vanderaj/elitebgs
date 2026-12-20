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

<!-- A faction's active, pending or recovering states. A trend is shown by an arrow and in words,
     never by colour alone (WCAG 1.4.1). -->
<template>
  <span v-if="!states.length" class="text-medium-emphasis">None</span>
  <ul v-else class="state-chips">
    <li v-for="item in items" :key="item.state">
      <v-chip size="small" :color="item.color" variant="tonal">
        <v-icon v-if="item.icon" :icon="item.icon" start aria-hidden="true" />
        {{ item.name }}<span v-if="item.trend" class="d-sr-only">, {{ item.trend }}</span>
      </v-chip>
    </li>
  </ul>
</template>

<script setup lang="ts">
import { mdiArrowDown, mdiArrowUp, mdiMinus } from '@mdi/js'
import { computed } from 'vue'
import type { ActiveState, TrendingState } from '@/api/client'
import { useGameNamesStore } from '@/stores/gameNames'
import { TREND_LABEL, type Trend, trendOf } from '@/utils/bgs'

const props = defineProps<{ states: Array<ActiveState | TrendingState> }>()
const names = useGameNamesStore()

const ICON: Record<Trend, string> = { up: mdiArrowUp, down: mdiArrowDown, steady: mdiMinus }
const COLOR: Record<Trend, string> = { up: 'success', down: 'error', steady: 'info' }

const items = computed(() =>
  props.states.map((s) => {
    const trend = 'trend' in s ? trendOf(s.trend) : undefined
    return {
      state: s.state,
      name: names.name('state', s.state),
      trend: trend && TREND_LABEL[trend],
      icon: trend && ICON[trend],
      color: trend ? COLOR[trend] : undefined,
    }
  }),
)
</script>

<style scoped>
.state-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 0;
  list-style: none;
}
</style>
