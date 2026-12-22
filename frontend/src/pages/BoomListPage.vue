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

<!-- A PowerPlay Boom list for one power: the unoccupied systems it could acquire, or its own
     systems to reinforce. The power is in the URL (?power=), so the list can be shared; it
     defaults to the user's pledge. -->
<template>
  <v-container class="page-wide">
    <h1 class="text-headline-large mb-4">{{ title }}</h1>
    <p class="text-body-large mb-2">{{ intro }}</p>
    <p class="text-body-medium mb-4">
      A system counts as in a Boom when its controlling faction has Boom active, and nothing else but Expansion or Civil
      Liberty. Trade and mining pay well there, which makes it a good place to earn control points. PowerPlay changes
      every Thursday at 07:00 UTC, and faction states at each tick, so check the system before you go.
      <router-link class="entity-link" :to="{ name: 'guide', hash: '#powerplay' }">About PowerPlay</router-link>
    </p>
    <v-select
      class="power-select mb-2"
      label="Power"
      :items="POWERS"
      :model-value="power"
      :prepend-inner-icon="mdiChessQueen"
      @update:model-value="choosePower"
    />
    <p v-if="!power" role="status">Choose a power to see its list.</p>
    <p v-else-if="loading" role="status">Loading the list…</p>
    <p v-else-if="failed" role="status">The list could not be loaded. Try again later.</p>
    <template v-else-if="result">
      <p role="status" class="mb-4">{{ countText }}</p>
      <columns-help :fields="headers.map((h) => h.field)" />
      <v-data-table
        mobile-breakpoint="sm"
        :aria-label="`${title}: ${power}`"
        :headers="headers"
        :items="rows"
        :sort-by="sortBy"
        :items-per-page="25"
        density="compact"
        item-value="_id"
        no-data-text="None"
      >
        <template v-for="h in headers" :key="h.key" #[`header.${h.key}`]="{ column, getSortIcon }">
          <column-header :field="h.field" :sort-icon="column.sortable ? getSortIcon(column) : undefined" />
        </template>
        <template #[`item.control`]="{ item }">{{ powerplayStateName(item.control) }}</template>
        <template #[`item.name`]="{ item }">
          <copy-name :name="item.name"
            ><router-link class="entity-link" :to="{ name: 'system-detail', params: { systemId: item._id } }">{{
              item.name
            }}</router-link></copy-name
          >
        </template>
        <template #[`item.faction`]="{ item }">
          <copy-name :name="item.controlling_faction.name"
            ><router-link
              class="entity-link"
              :to="{ name: 'faction-detail', params: { factionId: item.controlling_faction._id } }"
              >{{ item.controlling_faction.name }}</router-link
            ></copy-name
          >
        </template>
        <template #[`item.states`]="{ item }"><state-chips :states="item.active_states" /></template>
        <template #[`item.influence`]="{ item }">{{
          item.influence === undefined ? '' : formatInfluence(item.influence)
        }}</template>
        <template #[`item.supporting`]="{ item }">
          <template v-if="item.supporting">
            <copy-name :name="item.supporting.name"
              ><router-link
                class="entity-link"
                :to="{ name: 'system-detail', params: { systemId: item.supporting._id } }"
                >{{ item.supporting.name }}</router-link
              ></copy-name
            >
            <span class="detail-note"
              >{{ powerplayStateName(item.supporting.state) }}, {{ formatDistance(item.supporting.distance) }} ly</span
            >
          </template>
        </template>
        <template #[`item.progress`]="{ item }">{{
          item.progress === undefined ? '' : formatInfluence(item.progress)
        }}</template>
        <template #[`item.contested`]="{ item }">{{ item.contested ? 'Contested' : 'No' }}</template>
        <template #[`item.reinforcement`]="{ item }">{{ countOf(item.reinforcement) }}</template>
        <template #[`item.undermining`]="{ item }">{{ countOf(item.undermining) }}</template>
        <template #[`item.updated`]="{ item }">
          <updated-at v-if="item.updated_at" :time="item.updated_at" compact />
        </template>
        <template #[`item.powerplayUpdated`]="{ item }">
          <template v-if="item.powerplay_updated_at">
            <time :datetime="item.powerplay_updated_at">{{ formatAgo(item.powerplay_updated_at) }}</time>
            <span v-if="beforeCycle(item.powerplay_updated_at, result.cycleStart)" class="detail-note">
              <v-icon :icon="mdiClockAlert" size="small" aria-hidden="true" /> before this week’s cycle
            </span>
          </template>
        </template>
      </v-data-table>
    </template>
  </v-container>
</template>

<script setup lang="ts">
import { mdiChessQueen, mdiClockAlert } from '@mdi/js'
import { useHead } from '@unhead/vue'
import { computed, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { BoomAcquisition, BoomAcquisitions, BoomReinforcement, BoomReinforcements, Power } from '@/api/client'
import { fetchBoomAcquisitions, fetchBoomReinforcements } from '@/api/entities'
import ColumnHeader from '@/components/bgs/ColumnHeader.vue'
import ColumnsHelp from '@/components/bgs/ColumnsHelp.vue'
import StateChips from '@/components/bgs/StateChips.vue'
import UpdatedAt from '@/components/bgs/UpdatedAt.vue'
import CopyName from '@/components/bgs/CopyName.vue'
import { useLatestRequest } from '@/composables/useLatestRequest'
import { FIELDS, type Field } from '@/fields'
import { useAuthStore } from '@/stores/auth'
import { formatAgo, formatCount, formatInfluence } from '@/utils/bgs'
import { CONTROL_ORDER, beforeCycle, isPower, POWERS, powerplayStateName } from '@/utils/powerplay'

const { kind } = defineProps<{ kind: 'acquisitions' | 'reinforcements' }>()

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const title = computed(() => (kind === 'acquisitions' ? 'Boom Acquisitions' : 'Boom Reinforcements'))
const intro = computed(() =>
  kind === 'acquisitions'
    ? 'Unoccupied systems in a Boom that the power could acquire: within 20 ly of one of its Fortified systems or 30 ly of one of its Strongholds. Contested systems, where two or more powers have reached 30%, are included and marked.'
    : 'The systems the power controls that are in a Boom, which makes them easy to reinforce: Exploited systems first, as they are the easiest to lose, then Fortified, then Strongholds.',
)

// The power in the URL, else the user's pledge
const power = computed((): Power | null => {
  const asked = route.query.power
  if (isPower(asked)) return asked
  return auth.power
})

useHead({ title: () => (power.value ? `${title.value}: ${power.value}` : title.value) })

function choosePower(next: Power | null) {
  void router.replace({ query: { ...route.query, power: next ?? undefined } })
}

interface Row {
  _id: string
  name: string
  controlling_faction: { _id: string; name: string }
  influence?: number
  active_states: BoomAcquisition['active_states']
  updated_at?: string
  powerplay_updated_at?: string
  control?: BoomReinforcement['state']
  supporting?: BoomAcquisition['supporting']
  progress?: number
  contested?: boolean
  reinforcement?: number
  undermining?: number
  /** sort keys for the columns that show something else */
  distance?: number
  controlOrder?: number
  faction: string
  updated: string
  powerplayUpdated: string
}

const result = shallowRef<BoomAcquisitions | BoomReinforcements | null>(null)
const loading = shallowRef(false)
const failed = shallowRef(false)
const requests = useLatestRequest()

async function load() {
  const asked = power.value
  result.value = null
  failed.value = false
  if (!asked) {
    requests.cancel()
    loading.value = false
    return
  }
  const signal = requests.start()
  loading.value = true
  const fetcher = kind === 'acquisitions' ? fetchBoomAcquisitions : fetchBoomReinforcements
  const answer = await fetcher(asked, { signal }).catch(() => undefined)
  if (signal.aborted) return
  loading.value = false
  if (answer === undefined) failed.value = true
  else result.value = answer
}

watch([power, () => kind], load, { immediate: true })

const rows = computed((): Row[] =>
  (result.value?.systems ?? []).map((system: BoomAcquisition | BoomReinforcement) => {
    const row: Row = {
      ...system,
      faction: system.controlling_faction.name,
      updated: system.updated_at ?? '',
      powerplayUpdated: system.powerplay_updated_at ?? '',
    }
    if ('supporting' in system) row.distance = system.supporting.distance
    if ('state' in system) {
      row.control = system.state
      row.controlOrder = CONTROL_ORDER[system.state]
    }
    return row
  }),
)

const countText = computed(() => {
  const n = rows.value.length
  const noun = n === 1 ? 'system' : 'systems'
  return kind === 'acquisitions'
    ? `${String(n)} ${noun} ${power.value ?? ''} could acquire.`
    : `${String(n)} ${noun} of ${power.value ?? ''} to reinforce.`
})

interface Header {
  title: string
  field: Field
  key: string
  sortable: boolean
  align?: 'end'
  sortRaw?: (a: Row, b: Row) => number
}

function header(field: Field, key: string, more: Partial<Header> = {}): Header {
  return { title: field.label, field, key, sortable: true, ...more }
}

const SHARED_START = [
  header(FIELDS.system, 'name'),
  header(FIELDS.controllingFaction, 'faction'),
  header(FIELDS.activeStates, 'states', { sortable: false }),
  header(FIELDS.influence, 'influence', { align: 'end' }),
]
const SHARED_END = [header(FIELDS.updated, 'updated'), header(FIELDS.powerplayUpdated, 'powerplayUpdated')]

const headers = computed((): Header[] =>
  kind === 'acquisitions'
    ? [
        ...SHARED_START,
        header(FIELDS.supportingSystem, 'supporting', { sortRaw: (a, b) => (a.distance ?? 0) - (b.distance ?? 0) }),
        header(FIELDS.acquisitionProgress, 'progress', { align: 'end' }),
        header(FIELDS.contested, 'contested'),
        ...SHARED_END,
      ]
    : [
        header(FIELDS.controlType, 'control', {
          sortRaw: (a, b) => (a.controlOrder ?? 0) - (b.controlOrder ?? 0),
        }),
        ...SHARED_START,
        header(FIELDS.reinforcement, 'reinforcement', { align: 'end' }),
        header(FIELDS.undermining, 'undermining', { align: 'end' }),
        ...SHARED_END,
      ],
)

// Nearest supporting system first, or Exploited first: the order the API sends
const sortBy = computed(() => [{ key: kind === 'acquisitions' ? 'supporting' : 'control', order: 'asc' as const }])

function countOf(value: number | undefined): string {
  return value === undefined ? '' : formatCount(value)
}

function formatDistance(distance: number): string {
  return distance.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
</script>

<style scoped>
.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
.power-select {
  max-width: 360px;
}
.detail-note {
  display: block;
  font-size: 0.8125rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
</style>
