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
     systems a faction is in (linkTo="system"). Sorted by influence, filtered by name or state
     (and government, allegiance and happiness for a system's factions). -->
<template>
  <div>
    <columns-help :fields="headerFields" />
    <v-data-table
      mobile-breakpoint="sm"
      :aria-label="label"
      :headers="headers"
      :items="shownRows"
      :search="filter ?? ''"
      :custom-filter="matches"
      :sort-by="[{ key: 'influence', order: 'desc' }]"
      :items-per-page="linkTo === 'faction' ? -1 : 25"
      :hide-default-footer="linkTo === 'faction'"
      density="comfortable"
      item-value="id"
      :no-data-text="kinds.length && rows.length ? 'None with states of every kind selected' : 'None'"
      no-filter-text="Nothing matches the filter"
    >
      <template v-for="h in headers" :key="h.key" #[`header.${h.key}`]="{ column, getSortIcon }">
        <column-header :field="h.field" :sort-icon="column.sortable ? getSortIcon(column) : undefined" />
      </template>
      <template #[`item.controlling`]="{ item }">
        <template v-if="item.controlling">
          <v-icon :icon="mdiCrown" color="accent" aria-hidden="true" />
          <span class="d-sr-only">Controlling</span>
        </template>
      </template>
      <template #[`item.name`]="{ item }">
        <copy-name :name="item.name"
          ><router-link class="entity-link" :to="route(item.id)">{{ item.name }}</router-link></copy-name
        >
      </template>
      <template #[`item.influence`]="{ item }">
        {{ formatInfluence(item.influence) }}
        <!-- Its course over the history charts' window, once they have loaded it -->
        <influence-sparkline
          v-if="influenceLines"
          :points="pointsOf(item)"
          :time-min="influenceLines!.timeMin"
          :time-max="influenceLines!.timeMax"
          :period="influenceLines!.period"
        />
        <!-- Otherwise the share at a glance; the number above says it, so the bar is hidden from screen readers -->
        <span v-else class="influence-bar" aria-hidden="true">
          <span :style="{ width: `${Math.min(100, Math.max(0, item.influence * 100))}%` }" />
        </span>
        <ul v-if="warnings.get(item.id)" class="influence-warnings">
          <li v-for="warning in warnings.get(item.id)" :key="warning.kind">
            <v-chip size="x-small" color="warning" variant="tonal" label :title="warning.detail">
              <v-icon :icon="mdiAlertOutline" start aria-hidden="true" />
              {{ warning.label }}<span class="d-sr-only">: {{ warning.detail }}</span>
            </v-chip>
          </li>
        </ul>
      </template>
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
  </div>
</template>

<script setup lang="ts">
import { mdiAlertOutline, mdiArrowDown, mdiArrowUp, mdiCrown, mdiMinus } from '@mdi/js'
import { computed } from 'vue'
import type { ActiveState, TrendingState } from '@/api/client'
import ColumnHeader from '@/components/bgs/ColumnHeader.vue'
import ColumnsHelp from '@/components/bgs/ColumnsHelp.vue'
import InfluenceSparkline from '@/components/bgs/InfluenceSparkline.vue'
import StateChips from '@/components/bgs/StateChips.vue'
import UpdatedAt from '@/components/bgs/UpdatedAt.vue'
import CopyName from '@/components/bgs/CopyName.vue'
import { FIELDS } from '@/fields'
import { formatCount, formatInfluence } from '@/utils/bgs'
import type { InfluenceLines } from '@/utils/sparkline'
import { hasStatesOfKinds, statesKey, type StateCategoryKey } from '@/utils/stateCategories'
import { describeChange, type TickChange } from '@/utils/trend'
import { influenceWarnings } from '@/utils/warnings'
import type { RouteLocationRaw } from 'vue-router'

export interface PresenceRow {
  id: string
  name: string
  controlling: boolean
  /** named after the system, so Retreat can't force it out */
  native?: boolean
  /** how many of the system's stations and installations the faction owns, in a system's factions table */
  assets?: number
  influence: number
  state: string
  /** the state's game id ("war"), for rules that test it; `state` is its display name */
  stateId?: string
  happiness: string
  active: ActiveState[]
  pending: TrendingState[]
  recovering: TrendingState[]
  population?: number
  /** a faction's government and allegiance, in a system's factions table (linkTo="faction") */
  government?: string
  /** the government's game id, for the likely kind of conflict */
  governmentId?: string
  allegiance?: string
  updated: string
  /** what the last tick did to the influence (upstream #145); only shown with showTickChange */
  tickChange?: TickChange
}

const {
  rows,
  filter = '',
  kinds = [],
  linkTo,
  showTickChange,
  influenceLines = null,
  label,
} = defineProps<{
  rows: PresenceRow[]
  filter?: string | null
  /** state kinds from the state key: only rows with a state of every one are shown */
  kinds?: StateCategoryKey[]
  linkTo: 'faction' | 'system'
  showTickChange?: boolean
  /** each row's influence over the history charts' window, by name: drawn as sparklines */
  influenceLines?: InfluenceLines | null
  /** The table's accessible name, such as "Canonn: systems" */
  label: string
}>()

const lineByName = computed(() => new Map((influenceLines?.lines ?? []).map((line) => [line.name, line])))
// A row with no record in the window hasn't changed in it: a flat line from its last update
function pointsOf(row: PresenceRow): [number, number | null][] {
  const line = lineByName.value.get(row.name)
  if (line) return line.points
  const since = Math.max(influenceLines?.timeMin ?? 0, Date.parse(row.updated) || 0)
  return [[since, row.influence * 100]]
}

const shownRows = computed(() =>
  kinds.length ? rows.filter((r) => hasStatesOfKinds([...r.active, ...r.pending, ...r.recovering], kinds)) : rows,
)

// Expansion, coup, retreat and (among one system's factions) conflict warnings, from every row so
// filtering doesn't hide the faction a conflict warning names
const warnings = computed(() => influenceWarnings(rows, { sameSystem: linkTo === 'faction' }))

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
  {
    title: FIELDS.controlling.label,
    field: FIELDS.controlling,
    key: 'controlling',
    sortable: true,
    width: 1,
  },
  {
    title: linkTo === 'faction' ? FIELDS.faction.label : FIELDS.system.label,
    field: linkTo === 'faction' ? FIELDS.faction : FIELDS.system,
    key: 'name',
  },
  ...(linkTo === 'faction'
    ? [
        { title: FIELDS.government.label, field: FIELDS.government, key: 'government' },
        { title: FIELDS.allegiance.label, field: FIELDS.allegiance, key: 'allegiance' },
      ]
    : []),
  { title: FIELDS.influence.label, field: FIELDS.influence, key: 'influence', align: 'end' as const },
  ...(showTickChange
    ? [
        {
          title: FIELDS.tickChange.label,
          field: FIELDS.tickChange,
          key: 'tickChange',
          // Sorts by the change; rows without one sort as no change
          value: (row: PresenceRow) => (row.tickChange?.kind === 'change' ? row.tickChange.points : 0),
        },
      ]
    : []),
  { title: FIELDS.factionState.label, field: FIELDS.factionState, key: 'state' },
  // Happiness matters little to the BGS now: shown in a system's factions table only
  ...(linkTo === 'faction' ? [{ title: FIELDS.happiness.label, field: FIELDS.happiness, key: 'happiness' }] : []),
  // State columns sort by their states, grouped by kind, so rows with the same states sit together
  {
    title: FIELDS.activeStates.label,
    field: FIELDS.activeStates,
    key: 'active',
    value: (r: PresenceRow) => statesKey(r.active),
  },
  {
    title: FIELDS.pendingStates.label,
    field: FIELDS.pendingStates,
    key: 'pending',
    value: (r: PresenceRow) => statesKey(r.pending),
  },
  {
    title: FIELDS.recoveringStates.label,
    field: FIELDS.recoveringStates,
    key: 'recovering',
    value: (r: PresenceRow) => statesKey(r.recovering),
  },
  ...(linkTo === 'system'
    ? [{ title: FIELDS.population.label, field: FIELDS.population, key: 'population', align: 'end' as const }]
    : []),
  { title: FIELDS.updated.label, field: FIELDS.updated, key: 'updated' },
])

const headerFields = computed(() => headers.value.map((h) => h.field))

// What the filter box says it searches: name, state and warnings, and in a system's factions
// table the faction's government, allegiance and happiness
function matches(_value: unknown, query: string, item?: { raw: PresenceRow }) {
  if (!item) return false
  const q = query.toLowerCase()
  const { name, state, happiness, government, allegiance } = item.raw
  const warned = (warnings.value.get(item.raw.id) ?? []).map((w) => w.label)
  const searched = linkTo === 'faction' ? [name, state, happiness, government, allegiance] : [name, state]
  return [...searched, ...warned].some((text) => text?.toLowerCase().includes(q))
}
</script>

<style scoped>
.influence-bar {
  display: block;
  width: 6rem;
  max-width: 100%;
  height: 4px;
  margin: 2px 0 2px auto;
  border-radius: 2px;
  background: rgba(var(--v-theme-on-surface), 0.12);
  overflow: hidden;
}

.influence-bar > span {
  display: block;
  height: 100%;
  background: rgb(var(--v-theme-primary));
}

.influence-warnings {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 4px;
  margin: 2px 0;
  padding: 0;
  list-style: none;
}

.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
</style>
