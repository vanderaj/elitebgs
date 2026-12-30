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

<template>
  <v-container>
    <entity-status :state="state" noun="station" back="stations" />
    <template v-if="station">
      <copy-name :name="station.name" tag="div" class="mb-4"
        ><h1 class="text-headline-large">{{ station.name }}</h1></copy-name
      >

      <detail-list :items="details" :updated="station.updated_at" />
      <external-links :links="stationLinks(station.market_id)" :name="station.name" />

      <h2 class="text-headline-small mt-8 mb-4">Economies</h2>
      <p v-if="!economies.length">None recorded.</p>
      <ul v-else class="plain-list">
        <li v-for="economy in economies" :key="economy.name">
          {{ economy.name }} <span class="text-medium-emphasis">({{ economy.share }})</span>
        </li>
      </ul>

      <h2 class="text-headline-small mt-8 mb-4">{{ FIELDS.services.label }}</h2>
      <p v-if="!services.length">None recorded.</p>
      <ul v-else class="chip-list">
        <li v-for="service in services" :key="service">
          <v-chip size="small" variant="outlined">{{ service }}</v-chip>
        </li>
      </ul>

      <station-market :station-id="station._id" :station-name="station.name" />
      <station-equipment :station-id="station._id" />
    </template>
  </v-container>
</template>

<script setup lang="ts">
import { useHead } from '@unhead/vue'
import { computed } from 'vue'
import type { Station } from '@/api/client'
import { fetchStation } from '@/api/entities'
import DetailList, { type DetailItem } from '@/components/bgs/DetailList.vue'
import EntityStatus from '@/components/bgs/EntityStatus.vue'
import ExternalLinks from '@/components/bgs/ExternalLinks.vue'
import CopyName from '@/components/bgs/CopyName.vue'
import StationEquipment from '@/components/bgs/StationEquipment.vue'
import StationMarket from '@/components/bgs/StationMarket.vue'
import { useEntity } from '@/composables/useEntity'
import { FIELDS, serviceName } from '@/fields'
import { useGameNamesStore } from '@/stores/gameNames'
import { formatDistance } from '@/utils/bgs'
import { stationLinks } from '@/utils/external'
import { stateHintText } from '@/utils/stateHints'

const { stationId } = defineProps<{ stationId: string }>()
const names = useGameNamesStore()

const { entity: station, state } = useEntity<Station>(() => stationId, fetchStation)

useHead({ title: () => station.value?.name ?? 'Station' })

// A station only seen on approach so far has no type or distance until someone docks there
const NOT_KNOWN = 'Not known yet'

const details = computed((): DetailItem[] => {
  const s = station.value as Station
  return [
    { field: FIELDS.stationType, value: s.type ? names.name('station', s.type) : NOT_KNOWN },
    {
      field: FIELDS.system,
      value: s.system,
      to: { name: 'system-detail', params: { systemId: s.system_id } },
      copy: true,
    },
    {
      field: FIELDS.stationOwner,
      value: s.controlling_minor_faction_cased,
      to: s.controlling_minor_faction_id
        ? { name: 'faction-detail', params: { factionId: s.controlling_minor_faction_id } }
        : undefined,
      copy: true,
    },
    { field: FIELDS.government, value: names.name('government', s.government) },
    { field: FIELDS.allegiance, value: names.name('superpower', s.allegiance) },
    { field: FIELDS.state, value: names.name('state', s.state), hint: stateHintText(s.state) },
    { field: FIELDS.economy, value: names.name('economy', s.economy) },
    {
      field: FIELDS.distance,
      value: s.distance_from_star === undefined ? NOT_KNOWN : formatDistance(s.distance_from_star),
    },
  ]
})

// Each economy's share of the station's economy, largest first
const economies = computed(() => {
  const all = station.value?.all_economies ?? []
  const sum = all.reduce((total, e) => total + e.proportion, 0)
  return [...all]
    .sort((a, b) => b.proportion - a.proportion)
    .map((e) => ({
      name: names.name('economy', e.name),
      share: sum ? `${Math.round((e.proportion / sum) * 100)}%` : '—',
    }))
})

const services = computed(() => (station.value?.services ?? []).map((s) => serviceName(s.name)).sort())
</script>

<style scoped>
.plain-list {
  padding-left: 1.5em;
  list-style: disc;
}

.chip-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 0;
  list-style: none;
}
</style>
