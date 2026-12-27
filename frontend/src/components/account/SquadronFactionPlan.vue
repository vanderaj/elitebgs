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

<!-- The plan for one squadron faction: each of its systems, most urgent first, with what to do
     there. Mounted when its panel is first opened, so the faction's systems load only on demand. -->
<template>
  <template v-if="state === 'loading'">
    <p role="status">Loading {{ name }}'s systems…</p>
    <loading-outline shape="table" :rows="3" />
  </template>
  <p v-else-if="state === 'failed'" role="alert">Could not load {{ name }}'s systems. Try again later.</p>
  <p v-else-if="state === 'not-found'">This faction is no longer in the database.</p>
  <template v-else>
    <hidden-systems
      v-model:show-hidden="showHidden"
      :faction-id="id"
      :faction-name="name"
      :systems="systems"
      class="mb-2"
    />
    <p role="status" class="mb-4">{{ summary }}</p>
    <section :aria-labelledby="generalId" class="general mb-6 pa-4">
      <h3 :id="generalId" class="text-title-large mb-1">{{ general.title }}</h3>
      <ul class="actions">
        <li v-for="(a, i) in general.actions" :key="i">{{ a }}</li>
      </ul>
    </section>
    <article v-for="plan in shown" :key="plan.systemId" class="system mb-6">
      <h3 class="text-title-large">
        <router-link class="entity-link" :to="{ name: 'system-detail', params: { systemId: plan.systemId } }">{{
          plan.systemName
        }}</router-link>
      </h3>
      <p class="text-body-medium mb-1">
        {{ formatInfluence(plan.influence) }} influence<template v-if="plan.controlling">, controls the system</template
        ><template v-if="plan.native">, native (can't be retreated)</template>
      </p>
      <state-chips v-if="states(plan.systemId).length" :states="states(plan.systemId)" class="mb-2" />
      <ul class="suggestions">
        <li v-for="(s, i) in plan.suggestions" :key="i" class="mb-2">
          <v-chip size="small" variant="tonal" :color="URGENCY[s.urgency].color" class="me-2">{{
            URGENCY[s.urgency].label
          }}</v-chip>
          <strong>{{ s.title }}</strong>
          <ul class="actions">
            <li v-for="(a, j) in s.actions" :key="j">{{ a }}</li>
          </ul>
        </li>
      </ul>
      <v-btn
        variant="text"
        :prepend-icon="opened.has(plan.systemId) ? mdiChevronUp : mdiChevronDown"
        :aria-expanded="opened.has(plan.systemId)"
        @click="toggle(plan.systemId)"
        >{{ side === 'enemy' ? 'Who can lock it here' : 'Factions close to it here' }}</v-btn
      >
      <squadron-system-plan
        v-if="opened.has(plan.systemId)"
        :system-id="plan.systemId"
        :system-name="plan.systemName"
        :faction-id="id"
        :side="side"
        :sides="sides"
        class="mt-2"
      />
    </article>
    <v-btn v-if="plans.length > shown.length" variant="outlined" @click="showAll = true"
      >Show all {{ plans.length }} systems</v-btn
    >
  </template>
</template>

<script setup lang="ts">
import { mdiChevronDown, mdiChevronUp } from '@mdi/js'
import { computed, ref, shallowRef, useId } from 'vue'
import type { Faction } from '@/api/client'
import { fetchFaction } from '@/api/entities'
import LoadingOutline from '@/components/LoadingOutline.vue'
import HiddenSystems from '@/components/account/HiddenSystems.vue'
import SquadronSystemPlan from '@/components/account/SquadronSystemPlan.vue'
import StateChips from '@/components/bgs/StateChips.vue'
import { useEntity } from '@/composables/useEntity'
import { useAuthStore } from '@/stores/auth'
import { useGameNamesStore } from '@/stores/gameNames'
import { countOf, formatInfluence } from '@/utils/bgs'
import { factionPlans, generalAdvice, type Side, type SquadronSides, type Urgency } from '@/utils/squadron'

const { id, name, side, sides } = defineProps<{ id: string; name: string; side: Side; sides: SquadronSides }>()

// Shown before "Show all": the most urgent come first
const FIRST = 15

const URGENCY: Record<Urgency, { label: string; color: string }> = {
  urgent: { label: 'Act now', color: 'error' },
  soon: { label: 'Soon', color: 'warning' },
  routine: { label: 'Any time', color: 'info' },
}

const { entity, state } = useEntity<Faction>(
  () => id,
  (factionId, options) => fetchFaction(factionId, { ...options, systemDetails: true }),
)

const names = useGameNamesStore()
function stateName(state: string) {
  return names.name('state', state)
}
const allPlans = computed(() => (entity.value ? factionPlans(entity.value, side, sides, { stateName }) : []))

// The systems the user hides of this faction elsewhere on the site (only when they monitor it),
// left out here too unless shown for now
const auth = useAuthStore()
const showHidden = ref(false)
const systems = computed(() =>
  (entity.value?.faction_presence ?? []).map((p) => ({ id: p.system_id, name: p.system_name, influence: p.influence })),
)
const hidden = computed(() => new Set(showHidden.value ? [] : auth.hiddenSystems(id)))
const plans = computed(() => allPlans.value.filter((p) => !hidden.value.has(p.systemId)))
// A hidden system that needs action now is still mentioned, so hiding it never hides an emergency
const hiddenUrgent = computed(
  () => allPlans.value.filter((p) => p.urgency === 'urgent' && hidden.value.has(p.systemId)).length,
)
const general = computed(() => generalAdvice(side, entity.value?.government))
const generalId = useId()
const showAll = ref(false)
const shown = computed(() => (showAll.value ? plans.value : plans.value.slice(0, FIRST)))

const summary = computed(() => {
  const urgent = plans.value.filter((p) => p.urgency === 'urgent').length
  const count = countOf(plans.value.length, 'system')
  const line = urgent
    ? `${count}; ${urgent} ${urgent === 1 ? 'needs' : 'need'} action now.`
    : `${count}; nothing urgent.`
  const n = hiddenUrgent.value
  return n ? `${line} ${countOf(n, 'hidden system')} ${n === 1 ? 'needs' : 'need'} action now.` : line
})

function states(systemId: string) {
  const p = entity.value?.faction_presence?.find((x) => x.system_id === systemId)
  return p ? [...p.active_states, ...p.pending_states] : []
}

const opened = shallowRef(new Set<string>())
function toggle(systemId: string) {
  const next = new Set(opened.value)
  if (!next.delete(systemId)) next.add(systemId)
  opened.value = next
}
</script>

<style scoped>
.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}

.suggestions,
.actions {
  padding-inline-start: 1.25rem;
}

.suggestions {
  list-style: none;
  padding-inline-start: 0;
}

.general {
  max-width: 860px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 4px;
}

.system {
  max-width: 860px;
}
</style>
