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

<!-- A faction's presence in systems: the factions in a system (linkTo="faction") or the
     systems a faction is in (linkTo="system"). Sorted by influence, filtered by name, state
     or happiness. -->
<template>
  <v-data-table
    mobile-breakpoint="sm"
    :headers="headers"
    :items="rows"
    :search="filter ?? ''"
    :custom-filter="matches"
    :sort-by="[{ key: 'influence', order: 'desc' }]"
    :items-per-page="linkTo === 'faction' ? -1 : 25"
    :hide-default-footer="linkTo === 'faction'"
    density="comfortable"
    item-value="id"
    no-data-text="None"
    no-filter-text="Nothing matches the filter"
  >
    <template #[`item.controlling`]="{ item }">
      <template v-if="item.controlling">
        <v-icon :icon="mdiCrown" color="accent" aria-hidden="true" />
        <span class="d-sr-only">Controlling</span>
      </template>
    </template>
    <template #[`item.name`]="{ item }">
      <router-link class="entity-link" :to="route(item.id)">{{ item.name }}</router-link>
    </template>
    <template #[`item.influence`]="{ item }">{{ formatInfluence(item.influence) }}</template>
    <template #[`item.tickChange`]="{ item }">
      <span :class="item.tickChange?.kind === 'change' ? undefined : 'text-medium-emphasis'">
        <v-icon
          v-if="changeIcon(item.tickChange)"
          :icon="changeIcon(item.tickChange)"
          size="small"
          aria-hidden="true"
        />
        {{ describeChange(item.tickChange) }}
      </span>
    </template>
    <template #[`item.population`]="{ item }">{{
      item.population === undefined ? '' : formatCount(item.population)
    }}</template>
    <template #[`item.active`]="{ item }"><state-chips :states="item.active" /></template>
    <template #[`item.pending`]="{ item }"><state-chips :states="item.pending" /></template>
    <template #[`item.recovering`]="{ item }"><state-chips :states="item.recovering" /></template>
    <template #[`item.updated`]="{ item }"><updated-at :time="item.updated" compact /></template>
  </v-data-table>
</template>

<script setup lang="ts">
import { mdiArrowDown, mdiArrowUp, mdiCrown, mdiMinus } from '@mdi/js'
import { computed } from 'vue'
import type { ActiveState, TrendingState } from '@/api/client'
import StateChips from '@/components/bgs/StateChips.vue'
import UpdatedAt from '@/components/bgs/UpdatedAt.vue'
import { FIELDS } from '@/fields'
import { formatCount, formatInfluence } from '@/utils/bgs'
import { describeChange, type TickChange } from '@/utils/trend'
import type { RouteLocationRaw } from 'vue-router'

export interface PresenceRow {
  id: string
  name: string
  controlling: boolean
  influence: number
  state: string
  happiness: string
  active: ActiveState[]
  pending: TrendingState[]
  recovering: TrendingState[]
  population?: number
  /** a faction's government and allegiance, in a system's factions table (linkTo="faction") */
  government?: string
  allegiance?: string
  updated: string
  /** what the last tick did to the influence (upstream #145); only shown with showTickChange */
  tickChange?: TickChange
}

const {
  rows,
  filter = '',
  linkTo,
  showTickChange,
} = defineProps<{
  rows: PresenceRow[]
  filter?: string | null
  linkTo: 'faction' | 'system'
  showTickChange?: boolean
}>()

function changeIcon(change: TickChange | undefined) {
  return change?.kind !== 'change'
    ? undefined
    : change.points > 0
      ? mdiArrowUp
      : change.points < 0
        ? mdiArrowDown
        : mdiMinus
}

function route(id: string): RouteLocationRaw {
  return linkTo === 'faction'
    ? { name: 'faction-detail', params: { factionId: id } }
    : { name: 'system-detail', params: { systemId: id } }
}

const headers = computed(() => [
  { title: 'Controlling', key: 'controlling', sortable: true, width: 1 },
  { title: linkTo === 'faction' ? FIELDS.faction.label : FIELDS.system.label, key: 'name' },
  ...(linkTo === 'faction'
    ? [
        { title: FIELDS.government.label, key: 'government' },
        { title: FIELDS.allegiance.label, key: 'allegiance' },
      ]
    : []),
  { title: FIELDS.influence.label, key: 'influence', align: 'end' as const },
  ...(showTickChange
    ? [
        {
          title: FIELDS.tickChange.label,
          key: 'tickChange',
          // Sorts by the change; rows without one sort as no change
          value: (row: PresenceRow) => (row.tickChange?.kind === 'change' ? row.tickChange.points : 0),
        },
      ]
    : []),
  { title: FIELDS.factionState.label, key: 'state' },
  { title: FIELDS.happiness.label, key: 'happiness' },
  { title: FIELDS.activeStates.label, key: 'active', sortable: false },
  { title: FIELDS.pendingStates.label, key: 'pending', sortable: false },
  { title: FIELDS.recoveringStates.label, key: 'recovering', sortable: false },
  ...(linkTo === 'system' ? [{ title: FIELDS.population.label, key: 'population', align: 'end' as const }] : []),
  { title: FIELDS.updated.label, key: 'updated' },
])

// Name, state and happiness: what the filter box says it searches
function matches(_value: unknown, query: string, item?: { raw: PresenceRow }) {
  if (!item) return false
  const q = query.toLowerCase()
  const { name, state, happiness, government, allegiance } = item.raw
  return [name, state, happiness, government, allegiance].some((text) => text?.toLowerCase().includes(q))
}
</script>

<style scoped>
.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
</style>
