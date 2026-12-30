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

<!-- A list's search controls: a system to look near (typed, applied once typing pauses), how far
     from it, and the order. Shared by the market and black market lists. -->
<template>
  <div class="d-flex flex-wrap ga-4 mb-2">
    <v-text-field
      class="near-field"
      label="Near system"
      :model-value="nearText"
      :prepend-inner-icon="mdiMapMarkerRadiusOutline"
      clearable
      hint="Exact system name"
      @update:model-value="typeNear"
    />
    <v-select
      class="small-field"
      label="Within"
      :items="DISTANCES.map((d) => ({ title: `${String(d)} ly`, value: d }))"
      :model-value="maxDistance"
      :disabled="!nearSystem"
      @update:model-value="(next: number) => emit('change', { maxDistance: next })"
    />
    <v-select
      class="small-field"
      label="Sort by"
      :items="sorts.map((s) => ({ title: SORT_LABELS[s], value: s }))"
      :model-value="sort"
      @update:model-value="(next: S) => emit('change', { sort: next })"
    />
  </div>
</template>

<script setup lang="ts" generic="S extends Sort">
import { mdiMapMarkerRadiusOutline } from '@mdi/js'
import { ref, watch } from 'vue'
import { useDebounce } from '@/composables/useDebounce'
import { type Sort, SORT_LABELS } from '@/utils/markets'

const { nearSystem, maxDistance, sort, sorts } = defineProps<{
  nearSystem: string | null
  maxDistance: number
  /** the order in use */
  sort: S
  /** the orders on offer */
  sorts: readonly S[]
}>()
const emit = defineEmits<{ change: [{ nearSystem?: string | null; maxDistance?: number; sort?: S }] }>()

const DISTANCES = [10, 20, 30, 50, 100, 200, 500] as const

// The system name as typed: the page's state changes once the typing pauses
const nearText = ref('')
const debounce = useDebounce(600)
watch(
  () => nearSystem,
  (near) => {
    if ((near ?? '') !== nearText.value.trim()) nearText.value = near ?? ''
  },
  { immediate: true },
)
function typeNear(text: string | null) {
  nearText.value = text ?? ''
  debounce.run(() => emit('change', { nearSystem: nearText.value.trim() || null }))
}
</script>

<style scoped>
.near-field {
  min-width: 240px;
  max-width: 320px;
}
.small-field {
  max-width: 260px;
}
</style>
