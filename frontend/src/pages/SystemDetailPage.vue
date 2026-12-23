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
  <v-container fluid class="page-wide">
    <entity-status :state="state" noun="system" back="systems" />
    <template v-if="system">
      <copy-name :name="system.name" tag="div" class="mb-4"
        ><h1 class="text-headline-large">{{ system.name }}</h1></copy-name
      >
      <monitor-button :id="system._id" class="mb-6" kind="systems" :name="system.name" />

      <detail-list :items="details" :updated="system.updated_at" />
      <external-links :links="systemLinks(system.system_address)" :name="system.name" />

      <h2 class="text-headline-small mt-8 mb-4">Factions</h2>
      <v-row>
        <v-col cols="12" sm="8" md="6">
          <v-text-field
            v-model="filter"
            type="search"
            label="Filter factions"
            hint="By name, government, allegiance, state, happiness or warning"
            persistent-hint
            clearable
            autocomplete="off"
            :prepend-inner-icon="mdiFilterVariant"
          />
        </v-col>
      </v-row>
      <state-key v-model="kinds" class="mt-4" />
      <presence-table
        :rows="rows"
        :filter="filter"
        :kinds="kinds"
        :influence-lines="influenceLines"
        link-to="faction"
        :label="`${system.name}: factions`"
        class="mt-2"
      />

      <history-charts
        :id="systemId"
        kind="systems"
        :name="system.name"
        class="mt-8"
        @influence="influenceLines = $event"
      />

      <expansion-targets :system-id="systemId" class="mt-8" />

      <system-assets :system-id="systemId" :name="system.name" />

      <h2 class="text-headline-small mt-8 mb-4">Conflicts</h2>
      <p v-if="!system.conflicts?.length">No conflicts in this system.</p>
      <v-row v-else>
        <v-col v-for="(conflict, i) in system.conflicts" :key="i" cols="12" lg="6">
          <v-card variant="outlined">
            <v-card-title class="text-wrap">
              <h3 class="text-title-large">
                {{ conflict.faction1.name }} <span class="font-weight-regular">vs</span> {{ conflict.faction2.name }}
              </h3>
            </v-card-title>
            <v-card-subtitle
              >{{ titleCase(conflict.type)
              }}<template v-if="conflict.status">, {{ conflict.status }}</template></v-card-subtitle
            >
            <!-- Conflicts come with the system's own record (upstream #181) -->
            <v-card-text v-if="system.updated_at" class="pb-0">
              {{ FIELDS.updated.label }}: <updated-at :time="system.updated_at" compact />
            </v-card-text>
            <v-table density="compact">
              <thead>
                <tr>
                  <th scope="col">{{ FIELDS.faction.label }}</th>
                  <th scope="col">{{ FIELDS.stake.label }}</th>
                  <th scope="col">{{ FIELDS.daysWon.label }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="side in [conflict.faction1, conflict.faction2]" :key="side.name">
                  <th scope="row">
                    <copy-name :name="side.name"
                      ><router-link
                        v-if="side.faction_id"
                        class="entity-link"
                        :to="{ name: 'faction-detail', params: { factionId: side.faction_id } }"
                        >{{ side.name }}</router-link
                      ><template v-else>{{ side.name }}</template></copy-name
                    >
                  </th>
                  <td>
                    <template v-if="side.stake"
                      ><copy-name :name="side.stake"
                        ><router-link
                          v-if="side.station_id"
                          class="entity-link"
                          :to="{ name: 'station-detail', params: { stationId: side.station_id } }"
                          >{{ side.stake }}</router-link
                        ><template v-else>{{ side.stake }}</template></copy-name
                      ><span v-if="side.installation_id" class="text-medium-emphasis"> (installation)</span></template
                    ><template v-else>Nothing</template>
                  </td>
                  <td>{{ side.days_won }}</td>
                </tr>
              </tbody>
            </v-table>
          </v-card>
        </v-col>
      </v-row>
    </template>
  </v-container>
</template>

<script setup lang="ts">
import { mdiFilterVariant } from '@mdi/js'
import { useHead } from '@unhead/vue'
import { computed, defineAsyncComponent, ref, shallowRef } from 'vue'
import type { System } from '@/api/client'
import { fetchSystem } from '@/api/entities'
import DetailList, { type DetailItem } from '@/components/bgs/DetailList.vue'
import EntityStatus from '@/components/bgs/EntityStatus.vue'
import ExternalLinks from '@/components/bgs/ExternalLinks.vue'
import ExpansionTargets from '@/components/bgs/ExpansionTargets.vue'
import MonitorButton from '@/components/bgs/MonitorButton.vue'
import PresenceTable from '@/components/bgs/PresenceTable.vue'
import StateKey from '@/components/bgs/StateKey.vue'
import SystemAssets from '@/components/bgs/SystemAssets.vue'
import UpdatedAt from '@/components/bgs/UpdatedAt.vue'
import CopyName from '@/components/bgs/CopyName.vue'
import { useEntity } from '@/composables/useEntity'
import { FIELDS } from '@/fields'
import { fallbackName as titleCase, useGameNamesStore } from '@/stores/gameNames'
import { formatCount } from '@/utils/bgs'
import { systemRows } from '@/utils/presence'
import { systemLinks } from '@/utils/external'
import type { StateCategoryKey } from '@/utils/stateCategories'
import { powerplayDetails, powerplaySummary } from '@/utils/powerplay'
import { stateHintText } from '@/utils/stateHints'
import type { InfluenceLines } from '@/utils/sparkline'

const { systemId } = defineProps<{ systemId: string }>()

// Each row's influence over the charts' window, for the table's sparklines
const influenceLines = shallowRef<InfluenceLines | null>(null)

// The charts load ECharts, so they come in their own chunk
const HistoryCharts = defineAsyncComponent(() => import('@/components/charts/HistoryCharts.vue'))
const names = useGameNamesStore()

const { entity: system, state } = useEntity<System>(
  () => systemId,
  (id, { signal }) => fetchSystem(id, { factionDetails: true, signal }),
)

useHead({ title: () => system.value?.name ?? 'System' })

const filter = ref('')
// State kinds chosen in the state key
const kinds = ref<StateCategoryKey[]>([])

const details = computed((): DetailItem[] => {
  const s = system.value as System
  return [
    { field: FIELDS.government, value: names.name('government', s.government) },
    { field: FIELDS.allegiance, value: names.name('superpower', s.allegiance) },
    { field: FIELDS.primaryEconomy, value: names.name('economy', s.primary_economy) },
    { field: FIELDS.secondaryEconomy, value: names.name('economy', s.secondary_economy) },
    { field: FIELDS.security, value: names.name('security', s.security) },
    { field: FIELDS.population, value: formatCount(s.population) },
    { field: FIELDS.state, value: names.name('state', s.state), hint: stateHintText(s.state) },
    {
      field: FIELDS.controllingFaction,
      value: s.controlling_minor_faction_cased,
      to: s.controlling_minor_faction_id
        ? { name: 'faction-detail', params: { factionId: s.controlling_minor_faction_id } }
        : undefined,
      copy: true,
    },
    { field: FIELDS.powerplay, value: powerplaySummary(s.powerplay), note: powerplayDetails(s.powerplay) },
  ]
})

const rows = computed(() => (system.value ? systemRows(system.value, names.name) : []))
</script>

<style scoped>
.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
</style>
