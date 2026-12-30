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

<!-- Outfitting and shipyards: which kinds of station sell a module or ship, and where to buy it.
     Everything the page shows is chosen in the URL, so a view can be shared. -->
<template>
  <v-container class="page-wide">
    <h1 class="text-headline-large mb-4">Outfitting and shipyards</h1>
    <p class="text-body-large mb-2">
      Find where to buy modules and ships, and compare how often they are sold by security, government, economy, the
      owner’s state, station type or colonised against original stations.
    </p>
    <p class="text-body-medium mb-4">
      Each station’s latest outfitting and shipyard reported to EDDN is used, with its owner’s states and its system’s
      security, government and population as they were then. Reports nobody has renewed for 30 days are left out.
      <router-link class="entity-link" :to="{ name: 'guide', hash: '#outfitting' }"
        >About outfitting and shipyards</router-link
      >
    </p>
    <section aria-label="What to look for" class="mb-6">
      <div class="d-flex flex-wrap align-start ga-4">
        <v-radio-group
          inline
          label="Look for"
          :model-value="view.kind"
          hide-details
          @update:model-value="(kind: Kind | null) => kind && change({ kind, items: [] })"
        >
          <v-radio v-for="k in KINDS" :key="k" :label="KIND_LABELS[k]" :value="k" />
        </v-radio-group>
        <v-autocomplete
          class="item-field"
          :label="view.kind === 'modules' ? 'Modules' : 'Ships'"
          :items="items"
          :model-value="view.items"
          :loading="catalogue === null && !catalogueFailed"
          :prepend-inner-icon="view.kind === 'modules' ? mdiCogs : mdiRocketLaunchOutline"
          multiple
          chips
          closable-chips
          :hint="`Up to ${String(MAX_ITEMS)}: stations must sell every one`"
          persistent-hint
          :no-data-text="view.kind === 'modules' ? 'No module has that name' : 'No ship has that name'"
          @update:model-value="(next: string[]) => change({ items: next.slice(0, MAX_ITEMS) })"
        />
      </div>
      <station-filters-panel :filters="view" @change="change" />
    </section>
    <p v-if="catalogueFailed" role="status" class="mb-4">
      The list of {{ view.kind }} could not be loaded. Try again later.
    </p>
    <p v-else-if="!view.items.length" role="status">
      Choose {{ view.kind === 'modules' ? 'a module' : 'a ship' }} to see where it is sold.
    </p>
    <template v-else>
      <stock-stats :view="view" :item-names="itemNames" @change="change" />
      <stock-list :view="view" :item-names="itemNames" @change="change" />
    </template>
  </v-container>
</template>

<script setup lang="ts">
import { mdiCogs, mdiRocketLaunchOutline } from '@mdi/js'
import { useHead } from '@unhead/vue'
import { computed, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { fetchModules, fetchShips, type Module, type Ship } from '@/api/outfitting'
import StationFiltersPanel from '@/components/bgs/StationFiltersPanel.vue'
import StockList from '@/components/bgs/StockList.vue'
import StockStats from '@/components/bgs/StockStats.vue'
import { useLatestRequest } from '@/composables/useLatestRequest'
import {
  type Kind,
  KIND_LABELS,
  KINDS,
  MAX_ITEMS,
  parseStockView,
  type StockView,
  stockViewQuery,
} from '@/utils/outfitting'

const route = useRoute()
const router = useRouter()

const view = computed(() => parseStockView(route.query))

// The modules or ships to choose from, loaded for the kind shown
const catalogue = shallowRef<(Module | Ship)[] | null>(null)
const catalogueFailed = shallowRef(false)
const requests = useLatestRequest()
watch(
  () => view.value.kind,
  async (kind) => {
    const signal = requests.start()
    catalogue.value = null
    catalogueFailed.value = false
    try {
      const loaded = kind === 'modules' ? await fetchModules({ signal }) : await fetchShips({ signal })
      if (!signal.aborted) catalogue.value = loaded
    } catch {
      if (!signal.aborted) catalogueFailed.value = true
    }
  },
  { immediate: true },
)

const items = computed(() =>
  (catalogue.value ?? []).map((item) => ({
    title: item.name,
    value: item.symbol,
    props: { subtitle: 'category' in item ? item.category : undefined },
  })),
)

const conjunction = new Intl.ListFormat('en-GB', { type: 'conjunction' })
const itemNames = computed(() => {
  const named = new Map((catalogue.value ?? []).map((item) => [item.symbol, item.name]))
  return conjunction.format(view.value.items.map((symbol) => named.get(symbol) ?? symbol))
})

useHead({
  title: () => (view.value.items.length ? `Outfitting: ${itemNames.value}` : 'Outfitting and shipyards'),
})

function change(next: Partial<StockView>) {
  void router.replace({ query: stockViewQuery({ ...view.value, ...next }) })
}
</script>

<style scoped>
.item-field {
  flex: 1 1 320px;
  min-width: 0;
  max-width: 640px;
}
.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
</style>
