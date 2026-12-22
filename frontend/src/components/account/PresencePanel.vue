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

<!-- The current presence table of one monitored faction (its systems) or system (its factions).
     Mounted when its panel is first opened, so the larger detailed records load only on demand. -->
<template>
  <template v-if="state === 'loading'">
    <p role="status">Loading…</p>
    <loading-outline shape="table" :rows="3" />
  </template>
  <p v-else-if="state === 'failed'" role="alert">Could not load the {{ noun }}'s details. Try again later.</p>
  <hidden-systems
    v-if="entity && kind === 'factions'"
    v-model:show-hidden="showHidden"
    :faction-id="id"
    :faction-name="name"
    :systems="allRows"
    class="mb-2"
  />
  <presence-table
    v-if="entity"
    :rows="rows"
    :link-to="kind === 'factions' ? 'system' : 'faction'"
    :influence-lines="influenceLines"
    :aria-label="`${name}: ${kind === 'factions' ? 'systems' : 'factions'}`"
  />
  <history-charts
    v-if="entity"
    :id="id"
    :kind="kind"
    :heading="`${name}: influence`"
    heading-tag="h3"
    only="influence"
    :hidden-systems="hiddenNames"
    class="mt-6"
    @influence="influenceLines = $event"
  />
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, ref, shallowRef } from 'vue'
import type { MonitorKind } from '@/api/auth'
import type { Faction, System } from '@/api/client'
import { fetchFaction, fetchSystem } from '@/api/entities'
import LoadingOutline from '@/components/LoadingOutline.vue'
import HiddenSystems from '@/components/account/HiddenSystems.vue'
import PresenceTable from '@/components/bgs/PresenceTable.vue'
import { useEntity } from '@/composables/useEntity'
import { useAuthStore } from '@/stores/auth'
import { useGameNamesStore } from '@/stores/gameNames'
import { factionRows, systemRows } from '@/utils/presence'
import type { InfluenceLines } from '@/utils/sparkline'

const { kind, id, name } = defineProps<{ kind: MonitorKind; id: string; name: string }>()

// Each row's influence over the charts' window, for the table's sparklines
const influenceLines = shallowRef<InfluenceLines | null>(null)

const names = useGameNamesStore()
const auth = useAuthStore()

// The chart loads ECharts, so it comes in its own chunk
const HistoryCharts = defineAsyncComponent(() => import('@/components/charts/HistoryCharts.vue'))

const noun = computed(() => (kind === 'factions' ? 'faction' : 'system'))
const { entity, state } = useEntity<Faction | System>(
  () => id,
  (key, { signal }) =>
    kind === 'factions'
      ? fetchFaction(key, { systemDetails: true, signal })
      : fetchSystem(key, { factionDetails: true, signal }),
)

const allRows = computed(() => {
  if (!entity.value) return []
  return kind === 'factions'
    ? factionRows(entity.value as Faction, names.name)
    : systemRows(entity.value as System, names.name)
})

// A monitored faction's systems the user hides, unless shown for now
const showHidden = ref(false)
const hidden = computed(() => new Set(kind === 'factions' && !showHidden.value ? auth.hiddenSystems(id) : []))
const rows = computed(() => allRows.value.filter((row) => !hidden.value.has(row.id)))
const hiddenNames = computed(() => allRows.value.filter((row) => hidden.value.has(row.id)).map((row) => row.name))
</script>
