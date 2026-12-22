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

<!-- The key to the state chips' colours (upstream #222), which is also a filter: each colour is a
     toggle button, and the table shows only the rows with states of every kind selected. -->
<template>
  <div class="state-key">
    <span id="state-key-label" class="text-medium-emphasis">State kinds:</span>
    <ul class="state-key__list" aria-labelledby="state-key-label">
      <li v-for="category in STATE_CATEGORIES" :key="category.key">
        <v-chip
          tag="button"
          type="button"
          size="small"
          :color="category.color"
          :variant="isSelected(category.key) ? 'flat' : 'tonal'"
          :prepend-icon="category.icon"
          :append-icon="isSelected(category.key) ? mdiCheck : undefined"
          :aria-pressed="isSelected(category.key)"
          :title="`Show only rows with ${article(category.label)} ${category.label.toLowerCase()} state`"
          @click="toggle(category.key)"
          >{{ category.label }}</v-chip
        >
      </li>
    </ul>
    <span class="text-body-small text-medium-emphasis">Select kinds to show only rows with states of each</span>
  </div>
</template>

<script setup lang="ts">
import { mdiCheck } from '@mdi/js'
import { STATE_CATEGORIES, type StateCategoryKey } from '@/utils/stateCategories'

/** The kinds selected: the table shows rows with a state of every one */
const selected = defineModel<StateCategoryKey[]>({ default: () => [] })

function isSelected(kind: StateCategoryKey): boolean {
  return selected.value.includes(kind)
}

// "an influence state", "a conflict state"
function article(word: string): string {
  return /^[aeiou]/i.test(word) ? 'an' : 'a'
}

function toggle(kind: StateCategoryKey): void {
  selected.value = isSelected(kind) ? selected.value.filter((k) => k !== kind) : [...selected.value, kind]
}
</script>

<style scoped>
.state-key {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.state-key__list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>
