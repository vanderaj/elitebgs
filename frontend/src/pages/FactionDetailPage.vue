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
    <entity-status :state="state" noun="faction" back="factions" />
    <template v-if="faction">
      <copy-name :name="faction.name" tag="div" class="mb-4"
        ><h1 class="text-headline-large">{{ faction.name }}</h1></copy-name
      >
      <monitor-button :id="faction._id" class="mb-6" kind="factions" :name="faction.name" />

      <detail-list :items="details" :updated="faction.updated_at" />
      <external-links :links="factionLinks(faction.name)" :name="faction.name" />

      <h2 class="text-headline-small mt-8 mb-4">Systems</h2>
      <hidden-systems
        v-model:show-hidden="showHidden"
        :faction-id="faction._id"
        :faction-name="faction.name"
        :systems="allRows"
        class="mb-2"
      />
      <v-row>
        <v-col cols="12" sm="8" md="6">
          <v-text-field
            v-model="filter"
            type="search"
            label="Filter systems"
            hint="By name, state or warning"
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
        link-to="system"
        show-tick-change
        :label="`${faction.name}: systems`"
        class="mt-2"
      />

      <history-charts
        :id="factionId"
        kind="factions"
        :name="faction.name"
        :hidden-systems="hiddenNames"
        class="mt-8"
        @influence="influenceLines = $event"
      />

      <h2 class="text-headline-small mt-8 mb-4">Conflicts</h2>
      <p v-if="!conflicts.length">Not in a conflict anywhere.</p>
      <columns-help v-if="conflicts.length" :fields="CONFLICT_HEADERS.map((h) => h.field)" />
      <v-data-table
        v-if="conflicts.length"
        :aria-label="`${faction.name}: conflicts`"
        mobile-breakpoint="sm"
        :headers="CONFLICT_HEADERS"
        :items="conflicts"
        :items-per-page="-1"
        hide-default-footer
        density="comfortable"
      >
        <template v-for="h in CONFLICT_HEADERS" :key="h.key" #[`header.${h.key}`]="{ column, getSortIcon }">
          <column-header :field="h.field" :sort-icon="column.sortable ? getSortIcon(column) : undefined" />
        </template>
        <template #[`item.system`]="{ item }">
          <copy-name :name="item.system"
            ><router-link class="entity-link" :to="{ name: 'system-detail', params: { systemId: item.systemId } }">{{
              item.system
            }}</router-link></copy-name
          >
        </template>
        <template #[`item.opponent`]="{ item }">
          <copy-name :name="item.opponent"
            ><router-link
              v-if="item.opponentId"
              class="entity-link"
              :to="{ name: 'faction-detail', params: { factionId: item.opponentId } }"
              >{{ item.opponent }}</router-link
            ><template v-else>{{ item.opponent }}</template></copy-name
          >
        </template>
        <template #[`item.stake`]="{ item }">
          <copy-name v-if="item.stake !== 'Nothing'" :name="item.stake" /><template v-else>Nothing</template>
        </template>
        <template #[`item.updated`]="{ item }"><updated-at :time="item.updated" compact /></template>
      </v-data-table>

      <faction-stations :id="factionId" :name="faction.name" />
    </template>
  </v-container>
</template>

<script setup lang="ts">
import { mdiFilterVariant } from '@mdi/js'
import { useHead } from '@unhead/vue'
import { computed, defineAsyncComponent, ref, shallowRef, watch } from 'vue'
import type { Faction } from '@/api/client'
import { fetchFaction, fetchFactionHistoryEntries } from '@/api/entities'
import HiddenSystems from '@/components/account/HiddenSystems.vue'
import ColumnHeader from '@/components/bgs/ColumnHeader.vue'
import ColumnsHelp from '@/components/bgs/ColumnsHelp.vue'
import DetailList, { type DetailItem } from '@/components/bgs/DetailList.vue'
import EntityStatus from '@/components/bgs/EntityStatus.vue'
import ExternalLinks from '@/components/bgs/ExternalLinks.vue'
import FactionStations from '@/components/bgs/FactionStations.vue'
import MonitorButton from '@/components/bgs/MonitorButton.vue'
import PresenceTable from '@/components/bgs/PresenceTable.vue'
import StateKey from '@/components/bgs/StateKey.vue'
import UpdatedAt from '@/components/bgs/UpdatedAt.vue'
import CopyName from '@/components/bgs/CopyName.vue'
import { useEntity } from '@/composables/useEntity'
import { useLatestRequest } from '@/composables/useLatestRequest'
import { FIELDS } from '@/fields'
import { useAuthStore } from '@/stores/auth'
import { fallbackName as titleCase, useGameNamesStore } from '@/stores/gameNames'
import { useTicksStore } from '@/stores/ticks'
import { formatCount } from '@/utils/bgs'
import { factionLinks } from '@/utils/external'
import { factionRows } from '@/utils/presence'
import { tickChanges } from '@/utils/trend'
import type { StateCategoryKey } from '@/utils/stateCategories'
import type { InfluenceLines } from '@/utils/sparkline'

const { factionId } = defineProps<{ factionId: string }>()

// Each row's influence over the charts' window, for the table's sparklines
const influenceLines = shallowRef<InfluenceLines | null>(null)

// The charts load ECharts, so they come in their own chunk
const HistoryCharts = defineAsyncComponent(() => import('@/components/charts/HistoryCharts.vue'))
const names = useGameNamesStore()

const { entity: faction, state } = useEntity<Faction>(
  () => factionId,
  (id, { signal }) => fetchFaction(id, { systemDetails: true, signal }),
)

useHead({ title: () => faction.value?.name ?? 'Faction' })

const filter = ref('')
// State kinds chosen in the state key
const kinds = ref<StateCategoryKey[]>([])
const presence = computed(() => faction.value?.faction_presence ?? [])
function controls(p: (typeof presence.value)[number]) {
  return p.system_details?.controlling_minor_faction_id === faction.value?._id
}

const details = computed((): DetailItem[] => {
  const f = faction.value as Faction
  return [
    { field: FIELDS.government, value: names.name('government', f.government) },
    { field: FIELDS.allegiance, value: names.name('superpower', f.allegiance) },
    { field: FIELDS.systemsPresent, value: formatCount(presence.value.length) },
    { field: FIELDS.systemsControlled, value: formatCount(presence.value.filter(controls).length) },
  ]
})

// What the last tick did in each system (upstream #145): the influence values from the two days
// before the latest tick, against the current ones. Two days keeps big factions under the API's
// history limit; a system not updated then shows "no earlier data".
const BEFORE_TICK_MS = 2 * 24 * 60 * 60 * 1000
const ticks = useTicksStore()
const historyBeforeTick = shallowRef<NonNullable<Faction['history']>>([])
const historyRequests = useLatestRequest()
watch(
  () => [factionId, ticks.current?.time] as const,
  async ([id, tick]) => {
    const signal = historyRequests.start()
    historyBeforeTick.value = []
    if (!tick) return
    const tickMs = Date.parse(tick)
    const found = await fetchFactionHistoryEntries(id, {
      timeMin: tickMs - BEFORE_TICK_MS,
      timeMax: tickMs - 1,
      signal,
    }).catch(() => [])
    if (!signal.aborted) historyBeforeTick.value = found
  },
  { immediate: true },
)
const changes = computed(() => tickChanges(presence.value, historyBeforeTick.value, ticks.current?.time))

const allRows = computed(() =>
  faction.value
    ? factionRows(faction.value, names.name).map((row) => ({ ...row, tickChange: changes.value.get(row.id) }))
    : [],
)

// The systems the signed-in user hides of this faction, when they monitor it, unless shown for now
const auth = useAuthStore()
const showHidden = ref(false)
const hidden = computed(() => new Set(showHidden.value ? [] : auth.hiddenSystems(factionId)))
const rows = computed(() => allRows.value.filter((row) => !hidden.value.has(row.id)))
const hiddenNames = computed(() => allRows.value.filter((row) => hidden.value.has(row.id)).map((row) => row.name))

const CONFLICT_HEADERS = [
  { title: FIELDS.system.label, field: FIELDS.system, key: 'system' },
  { title: FIELDS.conflictType.label, field: FIELDS.conflictType, key: 'type' },
  { title: FIELDS.conflictStatus.label, field: FIELDS.conflictStatus, key: 'status' },
  { title: FIELDS.opponent.label, field: FIELDS.opponent, key: 'opponent' },
  { title: FIELDS.stake.label, field: FIELDS.stake, key: 'stake' },
  { title: FIELDS.daysWon.label, field: FIELDS.daysWon, key: 'daysWon', align: 'end' as const },
  { title: FIELDS.updated.label, field: FIELDS.updated, key: 'updated' },
]

const conflicts = computed(() =>
  presence.value
    .filter((p) => !hidden.value.has(p.system_id))
    .flatMap((p) =>
      p.conflicts.map((c) => ({
        system: p.system_name,
        systemId: p.system_id,
        type: names.name('state', c.type),
        status: c.status ? titleCase(c.status) : '—',
        opponent: c.opponent_name,
        opponentId: c.opponent_faction_id,
        stake: c.stake || 'Nothing',
        daysWon: c.days_won ?? 0,
        // Conflicts come with the faction's presence in the system (upstream #181)
        updated: p.updated_at,
      })),
    ),
)
</script>

<style scoped>
.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
</style>
