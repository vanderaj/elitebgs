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

<!-- The filters on a station's situation when its market, outfitting or shipyard was reported:
     economy and its strength, owner state, government, security, station type, origin,
     population and age. Each change is emitted as part of the page's state, which lives in the URL. -->
<template>
  <v-expansion-panels class="mt-2" variant="accordion">
    <v-expansion-panel>
      <v-expansion-panel-title>
        {{ activeCount ? `Filters (${String(activeCount)} in use)` : 'Filters' }}
      </v-expansion-panel-title>
      <v-expansion-panel-text>
        <div class="filter-grid">
          <v-autocomplete
            label="Station economy"
            :items="choices('economy')"
            :model-value="filters.economy"
            multiple
            chips
            closable-chips
            @update:model-value="(economy: string[]) => emit('change', { economy })"
          />
          <v-text-field
            label="Economy strength at least"
            type="number"
            min="0"
            max="100"
            step="0.5"
            :disabled="filters.economy.length !== 1"
            :hint="
              filters.economy.length === 1
                ? 'Colonised stations report their economies’ combined strength, often 2 or more'
                : 'Choose exactly one economy first'
            "
            persistent-hint
            :model-value="typed.minStrength"
            @update:model-value="(text: string) => type('minStrength', text, 100)"
          />
          <v-autocomplete
            label="Owner state"
            :items="choices('state')"
            :model-value="filters.state"
            multiple
            chips
            closable-chips
            @update:model-value="(state: string[]) => emit('change', { state })"
          />
          <v-autocomplete
            label="Government"
            :items="choices('government')"
            :model-value="filters.government"
            multiple
            chips
            closable-chips
            @update:model-value="(government: string[]) => emit('change', { government })"
          />
          <v-select
            label="Security"
            :items="SECURITIES.map((s) => ({ title: SECURITY_LABELS[s], value: s }))"
            :model-value="filters.security"
            multiple
            chips
            closable-chips
            @update:model-value="(security: Security[]) => emit('change', { security })"
          />
          <v-autocomplete
            label="Station type"
            :items="stationTypes"
            :model-value="filters.stationType"
            multiple
            chips
            closable-chips
            @update:model-value="(stationType: string[]) => emit('change', { stationType })"
          />
          <v-select
            label="Origin"
            :items="ORIGINS.map((o) => ({ title: ORIGIN_LABELS[o], value: o }))"
            :model-value="filters.origin"
            clearable
            @update:model-value="(origin: Origin | null) => emit('change', { origin })"
          />
          <v-text-field
            label="Population at least"
            type="number"
            min="0"
            :model-value="typed.minPopulation"
            @update:model-value="(text: string) => type('minPopulation', text, 1e11)"
          />
          <v-text-field
            label="Population at most"
            type="number"
            min="0"
            :model-value="typed.maxPopulation"
            @update:model-value="(text: string) => type('maxPopulation', text, 1e11)"
          />
          <v-select
            label="Reported in the last"
            :items="MAX_AGES.map((d) => ({ title: d === 1 ? '1 day' : `${String(d)} days`, value: d }))"
            :model-value="filters.maxAge"
            @update:model-value="(maxAge: number) => emit('change', { maxAge })"
          />
        </div>
        <v-btn variant="text" color="primary" :disabled="!activeCount" @click="clear">Clear the filters</v-btn>
      </v-expansion-panel-text>
    </v-expansion-panel>
  </v-expansion-panels>
</template>

<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import { useDebounce } from '@/composables/useDebounce'
import { useGameNamesStore } from '@/stores/gameNames'
import {
  activeFilterCount,
  MAX_AGES,
  NO_FILTERS,
  type Origin,
  ORIGIN_LABELS,
  ORIGINS,
  type Security,
  SECURITIES,
  SECURITY_LABELS,
  type StationFilters,
  STATION_TYPES,
  UNOFFERED,
} from '@/utils/stationFilters'

const { filters } = defineProps<{ filters: StationFilters }>()
const emit = defineEmits<{ change: [Partial<StationFilters>] }>()

const names = useGameNamesStore()
// Typing a number waits for a pause, so each keystroke doesn't reload the page's data
const debounce = useDebounce(600)

function choices(kind: 'economy' | 'government' | 'state') {
  const table = names.ids?.[kind] ?? {}
  const left = UNOFFERED[kind] ?? []
  return Object.entries(table)
    .filter(([value]) => !left.includes(value))
    .map(([value, { name }]) => ({ title: name, value }))
    .sort((a, b) => a.title.localeCompare(b.title))
}

const stationTypes = computed(() =>
  STATION_TYPES.map((value) => ({ title: names.name('station', value), value })).sort((a, b) =>
    a.title.localeCompare(b.title),
  ),
)

// The number fields as typed: the page's state changes only once the typing pauses
type NumberKey = 'minStrength' | 'minPopulation' | 'maxPopulation'
const NUMBER_KEYS: NumberKey[] = ['minStrength', 'minPopulation', 'maxPopulation']
function shown(value: number | null): string {
  return value === null ? '' : String(value)
}
const typed = reactive<Record<NumberKey, string>>({ minStrength: '', minPopulation: '', maxPopulation: '' })
watch(
  () => NUMBER_KEYS.map((key) => filters[key]),
  (values) => NUMBER_KEYS.forEach((key, i) => (typed[key] = shown(values[i] ?? null))),
  { immediate: true },
)

const activeCount = computed(() => activeFilterCount(filters))

function numberOf(text: string | number, max: number): number | null {
  const n = typeof text === 'number' ? text : Number.parseFloat(text)
  return Number.isFinite(n) && n >= 0 && n <= max ? n : null
}

// Changes waiting for the typing to pause, merged so a quick edit of two fields keeps both
let pending: Partial<StationFilters> = {}

function type(key: NumberKey, text: string | number, max: number) {
  typed[key] = String(text)
  pending = { ...pending, [key]: numberOf(text, max) }
  debounce.run(() => {
    const change = pending
    pending = {}
    emit('change', change)
  })
}

function clear() {
  debounce.cancel()
  pending = {}
  emit('change', { ...NO_FILTERS })
}
</script>

<style scoped>
.filter-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 8px 16px;
}
</style>
