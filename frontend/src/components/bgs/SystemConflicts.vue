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

<!-- A system's conflicts, one card each: the two sides, the asset each risks losing (the game
     names each side's own asset as its stake) and what kind of asset it is, and the days won -->
<template>
  <section aria-labelledby="system-conflicts">
    <h2 id="system-conflicts" class="text-headline-small mt-8 mb-4">Conflicts</h2>
    <p v-if="!conflicts.length">No conflicts in this system.</p>
    <v-row v-else>
      <v-col v-for="(conflict, i) in conflicts" :key="i" cols="12" lg="6">
        <v-card variant="outlined">
          <v-card-title class="text-wrap">
            <h3 class="text-title-large">
              {{ conflict.faction1.name }} <span class="font-weight-regular">vs</span> {{ conflict.faction2.name }}
            </h3>
          </v-card-title>
          <v-card-subtitle
            >{{ names.name('state', conflict.type)
            }}<template v-if="conflict.status">, {{ conflict.status }}</template></v-card-subtitle
          >
          <!-- Conflicts come with the system's own record (upstream #181) -->
          <v-card-text v-if="updatedAt" class="pb-0">
            {{ FIELDS.updated.label }}: <updated-at :time="updatedAt" compact />
          </v-card-text>
          <v-table density="compact">
            <thead>
              <tr>
                <th scope="col"><column-header :field="FIELDS.faction" /></th>
                <th scope="col"><column-header :field="FIELDS.stake" /></th>
                <th scope="col"><column-header :field="FIELDS.stakeKind" /></th>
                <th scope="col"><column-header :field="FIELDS.daysWon" /></th>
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
                  <copy-name v-if="side.stake" :name="side.stake"
                    ><router-link
                      v-if="side.station_id"
                      class="entity-link"
                      :to="{ name: 'station-detail', params: { stationId: side.station_id } }"
                      >{{ side.stake }}</router-link
                    ><template v-else>{{ side.stake }}</template></copy-name
                  ><template v-else>Nothing: it risks only influence</template>
                </td>
                <td>{{ kindOf(side) }}</td>
                <td>{{ side.days_won }}</td>
              </tr>
            </tbody>
          </v-table>
        </v-card>
      </v-col>
    </v-row>
  </section>
</template>

<script setup lang="ts">
import { shallowRef, watch } from 'vue'
import type { System } from '@/api/client'
import { fetchStations } from '@/api/entities'
import ColumnHeader from '@/components/bgs/ColumnHeader.vue'
import CopyName from '@/components/bgs/CopyName.vue'
import UpdatedAt from '@/components/bgs/UpdatedAt.vue'
import { useLatestRequest } from '@/composables/useLatestRequest'
import { FIELDS } from '@/fields'
import { useGameNamesStore } from '@/stores/gameNames'

type Conflict = NonNullable<System['conflicts']>[number]
type Side = Conflict['faction1']

const { conflicts, updatedAt = '' } = defineProps<{ conflicts: Conflict[]; updatedAt?: string }>()

const names = useGameNamesStore()
const requests = useLatestRequest()
// The type of each station at stake, by id; null for a settlement only seen on approach
const stationTypes = shallowRef(new Map<string, string | null>())

watch(
  () => conflicts,
  async (list) => {
    const ids = [...new Set(list.flatMap((c) => [c.faction1.station_id, c.faction2.station_id]).filter((id) => !!id))]
    stationTypes.value = new Map()
    if (!ids.length) return
    const signal = requests.start()
    try {
      const stations = await fetchStations(ids as string[], { signal })
      if (signal.aborted) return
      stationTypes.value = new Map(stations.map((s) => [s._id, s.type ?? null]))
    } catch {
      // The kind is extra: without it the column says the stake is a station
    }
  },
  { immediate: true },
)

function kindOf(side: Side): string {
  if (!side.stake) return '—'
  if (side.installation_id) return 'Installation'
  if (!side.station_id) return 'Not seen yet'
  const type = stationTypes.value.get(side.station_id)
  if (type === null) return 'Settlement'
  return type ? names.name('station', type) : 'Station'
}
</script>

<style scoped>
.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
</style>
