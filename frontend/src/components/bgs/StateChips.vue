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

<!-- A faction's active, pending or recovering states, ordered and coloured by category
     (upstream #123, #222). The category is also in the chip's text for screen readers and in its
     tooltip, and a trend is shown by an arrow and in words: never by colour alone (WCAG 1.4.1).
     The tooltip adds how to extend or end the state; the Guide lists the same hints. -->
<template>
  <span v-if="!states.length" class="text-medium-emphasis">None</span>
  <ul v-else class="state-chips" :class="{ 'state-chips--inline': inline }">
    <li v-for="item in items" :key="item.state">
      <v-chip size="small" :color="item.color" variant="tonal" :title="item.title">
        <v-icon :icon="item.kindIcon" start aria-hidden="true" />{{ item.name
        }}<v-icon v-if="item.icon" :icon="item.icon" end aria-hidden="true" /><span class="d-sr-only"
          >, {{ item.category }}</span
        ><span v-if="item.trend" class="d-sr-only">, {{ item.trend }}</span>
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
import { categoryOrder, stateCategory } from '@/utils/stateCategories'
import { stateHintText } from '@/utils/stateHints'

const { states, inline = false } = defineProps<{
  states: Array<ActiveState | TrendingState>
  /** in a line of text, after other words, rather than a block of its own */
  inline?: boolean
}>()
const names = useGameNamesStore()

const ICON: Record<Trend, string> = { up: mdiArrowUp, down: mdiArrowDown, steady: mdiMinus }

const items = computed(() =>
  states
    .map((s) => {
      const trend = 'trend' in s ? trendOf(s.trend) : undefined
      const category = stateCategory(s.state)
      const name = names.name('state', s.state)
      return {
        state: s.state,
        name,
        category: category.label,
        order: categoryOrder(s.state),
        trend: trend && TREND_LABEL[trend],
        icon: trend && ICON[trend],
        color: category.color,
        kindIcon: category.icon,
        title: [
          [`${category.label} state`, trend && TREND_LABEL[trend]].filter(Boolean).join(', '),
          stateHintText(s.state),
        ]
          .filter(Boolean)
          .join('\n'),
      }
    })
    .sort((a, b) => a.order - b.order),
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

.state-chips--inline {
  display: inline-flex;
  vertical-align: middle;
}
</style>
