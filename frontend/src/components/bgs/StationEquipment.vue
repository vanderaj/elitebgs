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

<!-- A station's outfitting (its modules by category, in panels) and shipyard (its ships, each
     linking to the other stations that sell it), as last reported. -->
<template>
  <section aria-labelledby="station-outfitting">
    <h2 id="station-outfitting" class="text-headline-small mt-8 mb-2">Outfitting</h2>
    <p role="status" class="text-body-medium mb-2">
      {{ outfittingStatus }}<updated-at v-if="outfitting" class="ms-2" :time="outfitting.updated_at" />
    </p>
    <v-expansion-panels v-if="groups.length" multiple variant="accordion" class="mb-2">
      <v-expansion-panel v-for="group in groups" :key="group.category">
        <v-expansion-panel-title>{{ group.label }} ({{ group.modules.length }})</v-expansion-panel-title>
        <v-expansion-panel-text>
          <ul class="module-list">
            <li v-for="module in group.modules" :key="module.symbol">{{ module.name }}</li>
          </ul>
        </v-expansion-panel-text>
      </v-expansion-panel>
    </v-expansion-panels>
  </section>
  <section aria-labelledby="station-shipyard">
    <h2 id="station-shipyard" class="text-headline-small mt-8 mb-2">Shipyard</h2>
    <p role="status" class="text-body-medium mb-2">
      {{ shipyardStatus }}<updated-at v-if="shipyard" class="ms-2" :time="shipyard.updated_at" />
    </p>
    <ul v-if="shipyard?.ships.length" class="chip-list">
      <li v-for="ship in shipyard.ships" :key="ship.symbol">
        <v-chip
          size="small"
          variant="outlined"
          :to="{ name: 'outfitting', query: { kind: 'ships', ship: ship.symbol } }"
          :title="`Other stations selling the ${ship.name}`"
          >{{ ship.name }}</v-chip
        >
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import {
  fetchStationOutfitting,
  fetchStationShipyard,
  type StationOutfitting,
  type StationShipyard,
} from '@/api/outfitting'
import UpdatedAt from '@/components/bgs/UpdatedAt.vue'
import { useLatestRequest } from '@/composables/useLatestRequest'
import { modulesByCategory } from '@/utils/stationStock'

const { stationId } = defineProps<{ stationId: string }>()

const outfitting = shallowRef<StationOutfitting | null>(null)
const shipyard = shallowRef<StationShipyard | null>(null)
const loading = shallowRef(true)
const failed = shallowRef<{ outfitting: boolean; shipyard: boolean }>({ outfitting: false, shipyard: false })
const requests = useLatestRequest()

watch(
  () => stationId,
  async (id) => {
    const signal = requests.start()
    loading.value = true
    outfitting.value = null
    shipyard.value = null
    // Each loads on its own, so one failing still shows the other
    const [modules, ships] = await Promise.allSettled([
      fetchStationOutfitting(id, { signal }),
      fetchStationShipyard(id, { signal }),
    ])
    if (signal.aborted) return
    outfitting.value = modules.status === 'fulfilled' ? modules.value : null
    shipyard.value = ships.status === 'fulfilled' ? ships.value : null
    failed.value = { outfitting: modules.status === 'rejected', shipyard: ships.status === 'rejected' }
    loading.value = false
  },
  { immediate: true },
)

const groups = computed(() => (outfitting.value ? modulesByCategory(outfitting.value.modules) : []))

function statusOf(what: 'outfitting' | 'shipyard', count: number | undefined, noun: string): string {
  if (loading.value) return `Loading the ${what}…`
  if (failed.value[what]) return `The ${what} could not be loaded. Try again later.`
  if (count === undefined) return `No ${what} reported in the last 30 days.`
  return `Sells ${String(count)} ${noun}${count === 1 ? '' : 's'}, as last reported`
}

const outfittingStatus = computed(() => statusOf('outfitting', outfitting.value?.modules.length, 'module'))
const shipyardStatus = computed(() => statusOf('shipyard', shipyard.value?.ships.length, 'ship'))
</script>

<style scoped>
.module-list {
  columns: 18rem auto;
  column-gap: 2rem;
  padding-left: 1.25em;
}
.chip-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 0;
  list-style: none;
}
</style>
