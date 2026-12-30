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

<!-- Markets: how a commodity's price compares across kinds of station and system, and where to
     sell or buy it. Everything the page shows is chosen in the URL, so a view can be shared. -->
<template>
  <v-container class="page-wide">
    <h1 class="text-headline-large mb-4">Markets</h1>
    <p class="text-body-large mb-2">
      Compare what stations pay for a commodity, or ask for it, by security, government, economy, the owner’s state,
      station type or colonised against original stations, and find the best places to trade it, or the black markets
      that buy stolen and illegal goods.
    </p>
    <p class="text-body-medium mb-4">
      Each station’s latest market reported to EDDN is used, with its owner’s states and its system’s security,
      government and population as they were then. Markets nobody has reported for 30 days are left out, as are fleet
      carriers.
      <router-link class="entity-link" :to="{ name: 'guide', hash: '#markets' }">About markets</router-link>
    </p>
    <market-filters :view="view" :commodities="commodities" @change="change" />
    <p v-if="commoditiesFailed" role="status" class="mb-4">
      The list of commodities could not be loaded. Try again later.
    </p>
    <black-market-list
      v-else-if="view.side === 'blackmarket'"
      :view="view"
      :commodity-name="commodityName"
      @change="change"
    />
    <p v-else-if="!view.commodity" role="status">Choose a commodity to compare its prices.</p>
    <template v-else>
      <market-stats :view="view" :commodity-name="commodityName" @change="change" />
      <market-list :view="view" :commodity-name="commodityName" @change="change" />
    </template>
  </v-container>
</template>

<script setup lang="ts">
import { useHead } from '@unhead/vue'
import { computed, onMounted, shallowRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { type Commodity, fetchCommodities } from '@/api/markets'
import BlackMarketList from '@/components/bgs/BlackMarketList.vue'
import MarketFilters from '@/components/bgs/MarketFilters.vue'
import MarketList from '@/components/bgs/MarketList.vue'
import MarketStats from '@/components/bgs/MarketStats.vue'
import { type MarketView, parseView, viewQuery } from '@/utils/markets'

const route = useRoute()
const router = useRouter()

const view = computed(() => parseView(route.query))

const commodities = shallowRef<Commodity[] | null>(null)
const commoditiesFailed = shallowRef(false)
onMounted(async () => {
  try {
    commodities.value = await fetchCommodities()
  } catch {
    commoditiesFailed.value = true
  }
})

const commodityName = computed(() => {
  const symbol = view.value.commodity
  return commodities.value?.find((c) => c.symbol === symbol)?.name ?? symbol ?? ''
})

useHead({
  title: () => {
    if (view.value.side === 'blackmarket') return 'Black markets'
    return view.value.commodity ? `Markets: ${commodityName.value}` : 'Markets'
  },
})

function change(next: Partial<MarketView>) {
  void router.replace({ query: viewQuery({ ...view.value, ...next }) })
}
</script>

<style scoped>
.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
</style>
