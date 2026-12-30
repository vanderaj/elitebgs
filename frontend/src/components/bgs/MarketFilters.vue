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

<!-- The Markets page's choices: the commodity, whether to sell or buy it (or sell it on a black
     market), and which markets to count. Each change is emitted as part of the page's state, which lives in the URL. -->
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

    <station-filters-panel :filters="view" @change="(next) => emit('change', next)" />
  </section>
</template>

<script setup lang="ts">
import { mdiPackageVariantClosed } from '@mdi/js'
import { computed } from 'vue'
import type { Commodity } from '@/api/markets'
import StationFiltersPanel from '@/components/bgs/StationFiltersPanel.vue'
import { type Cargo, CARGO_LABELS, CARGOES, type MarketView, type Mode, MODES, SIDE_LABELS } from '@/utils/markets'

const { view, commodities } = defineProps<{ view: MarketView; commodities: Commodity[] | null }>()
const emit = defineEmits<{ change: [Partial<MarketView>] }>()

const commodityItems = computed(() =>
  (commodities ?? [])
    .map((c) => ({ title: c.name ?? c.symbol, value: c.symbol, props: { subtitle: c.category } }))
    .sort((a, b) => a.title.localeCompare(b.title)),
)
</script>

<style scoped>
.commodity-field {
  min-width: 280px;
  max-width: 420px;
}
</style>
