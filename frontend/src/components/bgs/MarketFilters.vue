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

<!-- The Markets page's choices: the commodity, whether to sell or buy it, and which markets
     to count. Each change is emitted as part of the page's state, which lives in the URL. -->
<template>
  <section aria-label="What to compare" class="mb-6">
    <div class="d-flex flex-wrap align-start ga-4">
      <v-autocomplete
        class="commodity-field"
        label="Commodity"
        :items="commodityItems"
        :model-value="view.commodity"
        :loading="commodities === null"
        :prepend-inner-icon="mdiPackageVariantClosed"
        :clearable="view.side === 'blackmarket'"
        :hint="view.side === 'blackmarket' ? 'Optional: leave it empty to list every black market' : undefined"
        :persistent-hint="view.side === 'blackmarket'"
        auto-select-first
        no-data-text="No commodity has that name"
        @update:model-value="(commodity: string | null) => emit('change', { commodity })"
      />
      <v-radio-group
        inline
        label="I want to"
        :model-value="view.side"
        hide-details
        @update:model-value="(side: Mode | null) => side && emit('change', { side })"
      >
        <v-radio v-for="s in MODES" :key="s" :label="SIDE_LABELS[s]" :value="s" />
      </v-radio-group>
      <v-radio-group
        v-if="view.side === 'blackmarket' && view.commodity"
        inline
        label="The cargo is"
        :model-value="view.cargo"
        hide-details
        @update:model-value="(cargo: Cargo | null) => cargo && emit('change', { cargo })"
      >
        <v-radio v-for="c in CARGOES" :key="c" :label="CARGO_LABELS[c]" :value="c" />
      </v-radio-group>
    </div>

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
              :model-value="view.economy"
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
              :disabled="view.economy.length !== 1"
              :hint="
                view.economy.length === 1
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
              :model-value="view.state"
              multiple
              chips
              closable-chips
              @update:model-value="(state: string[]) => emit('change', { state })"
            />
            <v-autocomplete
              label="Government"
              :items="choices('government')"
              :model-value="view.government"
              multiple
              chips
              closable-chips
              @update:model-value="(government: string[]) => emit('change', { government })"
            />
            <v-select
              label="Security"
              :items="SECURITIES.map((s) => ({ title: SECURITY_LABELS[s], value: s }))"
              :model-value="view.security"
              multiple
              chips
              closable-chips
              @update:model-value="(security: Security[]) => emit('change', { security })"
            />
            <v-autocomplete
              label="Station type"
              :items="stationTypes"
              :model-value="view.stationType"
              multiple
              chips
              closable-chips
              @update:model-value="(stationType: string[]) => emit('change', { stationType })"
            />
            <v-select
              label="Origin"
              :items="ORIGINS.map((o) => ({ title: ORIGIN_LABELS[o], value: o }))"
              :model-value="view.origin"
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
              :model-value="view.maxAge"
              @update:model-value="(maxAge: number) => emit('change', { maxAge })"
            />
          </div>
          <v-btn variant="text" color="primary" :disabled="!activeCount" @click="clear">Clear the filters</v-btn>
        </v-expansion-panel-text>
      </v-expansion-panel>
    </v-expansion-panels>
  </section>
</template>

<script setup lang="ts">
import { mdiPackageVariantClosed } from '@mdi/js'
import { computed, reactive, watch } from 'vue'
import type { Commodity } from '@/api/markets'
import { useDebounce } from '@/composables/useDebounce'
import { useGameNamesStore } from '@/stores/gameNames'
import {
  type Cargo,
  CARGO_LABELS,
  CARGOES,
  DEFAULT_MAX_AGE,
  MAX_AGES,
  type MarketView,
  type Mode,
  MODES,
  ORIGIN_LABELS,
  ORIGINS,
  type Origin,
  SECURITIES,
  SECURITY_LABELS,
  type Security,
  SIDE_LABELS,
  STATION_TYPES,
  UNOFFERED,
} from '@/utils/markets'

const { view, commodities } = defineProps<{ view: MarketView; commodities: Commodity[] | null }>()
const emit = defineEmits<{ change: [Partial<MarketView>] }>()

const names = useGameNamesStore()
// Typing a number waits for a pause, so each keystroke doesn't reload the page's data
const debounce = useDebounce(600)

const commodityItems = computed(() =>
  (commodities ?? [])
    .map((c) => ({ title: c.name ?? c.symbol, value: c.symbol, props: { subtitle: c.category } }))
    .sort((a, b) => a.title.localeCompare(b.title)),
)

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
  () => NUMBER_KEYS.map((key) => view[key]),
  (values) => NUMBER_KEYS.forEach((key, i) => (typed[key] = shown(values[i] ?? null))),
  { immediate: true },
)

const activeCount = computed(
  () =>
    [view.economy, view.state, view.government, view.security, view.stationType].filter((list) => list.length).length +
    [view.minStrength !== null && view.economy.length === 1, view.origin, view.minPopulation !== null]
      .concat([view.maxPopulation !== null, view.maxAge !== DEFAULT_MAX_AGE])
      .filter(Boolean).length,
)

function numberOf(text: string | number, max: number): number | null {
  const n = typeof text === 'number' ? text : Number.parseFloat(text)
  return Number.isFinite(n) && n >= 0 && n <= max ? n : null
}

// Changes waiting for the typing to pause, merged so a quick edit of two fields keeps both
let pending: Partial<MarketView> = {}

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
  emit('change', {
    economy: [],
    minStrength: null,
    state: [],
    government: [],
    security: [],
    stationType: [],
    origin: null,
    minPopulation: null,
    maxPopulation: null,
    maxAge: DEFAULT_MAX_AGE,
  })
}
</script>

<style scoped>
.commodity-field {
  min-width: 280px;
  max-width: 420px;
}
.filter-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 8px 16px;
}
</style>
