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

<!-- One system's plan for a squadron faction, with every faction there: for an enemy, the
     factions it could be locked with; for a supported faction, the ones close enough to fight it.
     Mounted when asked for, so the system's detailed record loads only on demand. -->
<template>
  <div class="system-plan">
    <p v-if="state === 'loading'" role="status">Loading the factions of {{ systemName }}…</p>
    <p v-else-if="state === 'failed' || state === 'not-found'" role="alert">
      Could not load the factions of {{ systemName }}. Try again later.
    </p>
    <template v-else>
      <h4 class="text-title-medium mb-1">{{ side === 'enemy' ? 'Lock its influence' : 'Factions close to it' }}</h4>
      <ul v-if="plans.length" class="plan-lines mb-3">
        <li v-for="plan in plans" :key="plan.id">{{ plan.text }}</li>
      </ul>
      <p v-else class="mb-3">{{ none }}</p>
      <v-table density="compact" class="neighbours" :aria-label="`Factions in ${systemName}`">
        <thead>
          <tr>
            <th scope="col">Faction</th>
            <th scope="col" class="text-end">Influence</th>
            <th scope="col" class="text-end">Assets</th>
            <th scope="col">Squadron</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="n in neighbours" :key="n.id">
            <td>
              <router-link class="entity-link" :to="{ name: 'faction-detail', params: { factionId: n.id } }">{{
                n.name
              }}</router-link><span v-if="n.controlling"> (controls)</span><span v-if="n.busy"> (in conflict)</span>
            </td>
            <td class="text-end">{{ formatInfluence(n.influence) }}</td>
            <td class="text-end">{{ n.assets ?? '–' }}</td>
            <td>{{ sideLabel(n.id) }}</td>
          </tr>
        </tbody>
      </v-table>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { fetchSystem } from '@/api/entities'
import { useEntity } from '@/composables/useEntity'
import { useAuthStore } from '@/stores/auth'
import { formatInfluence } from '@/utils/bgs'
import { lockPlans, neighboursOf, noPlansText, rivalPlans, type Side, type SquadronSides } from '@/utils/squadron'

const { systemId, systemName, factionId, side, sides } = defineProps<{
  systemId: string
  systemName: string
  factionId: string
  side: Side
  sides: SquadronSides
}>()

const auth = useAuthStore()
const { entity, state } = useEntity(
  () => systemId,
  (id, options) => fetchSystem(id, { ...options, factionDetails: true }),
)

const neighbours = computed(() =>
  entity.value ? neighboursOf(entity.value).sort((a, b) => b.influence - a.influence) : [],
)

const plans = computed(() =>
  side === 'enemy'
    ? lockPlans(factionId, neighbours.value, sides).map((p) => ({ id: p.partner.id, text: p.text }))
    : rivalPlans(factionId, neighbours.value, sides).map((p) => ({ id: p.rival.id, text: p.text })),
)

const none = computed(() => noPlansText(side))

function sideLabel(id: string): string {
  switch (auth.squadronSide(id)) {
    case 'primary':
      return 'Primary'
    case 'supported':
      return 'Supported'
    case 'enemy':
      return 'Enemy'
    default:
      return ''
  }
}
</script>

<style scoped>
.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}

.plan-lines {
  padding-inline-start: 1.25rem;
}

.neighbours {
  max-width: 640px;
}
</style>
