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

<!-- What factions in a system can fight over, on its page: its stations and settlements, and
     its installations (orbital assets you can't dock at, which are easy to forget) -->
<template>
  <section aria-labelledby="system-assets">
    <h2 id="system-assets" class="text-headline-small mt-8 mb-2">Stations and installations</h2>
    <p class="text-body-medium mb-4">
      A faction can only go into conflict over an asset it owns: a station, settlement or installation.
    </p>

    <h3 class="text-title-large mb-2">Stations</h3>
    <p role="status" class="text-body-medium mb-2">{{ stationStatus }}</p>
    <template v-if="stations.total.value">
      <columns-help :fields="STATION_HEADERS.map((h) => h.field)" />
      <!-- Two tables on one page: each pagination landmark needs its own name -->
      <v-defaults-provider :defaults="{ VPagination: { ariaLabel: `${name}: stations pages` } }">
        <v-data-table-server
          mobile-breakpoint="sm"
          :headers="STATION_HEADERS"
          :items="stationRows"
          :items-length="stations.total.value"
          :page="stations.page.value"
          :items-per-page="stations.limit.value"
          :items-per-page-options="pageSizeOptions(stations.total.value)"
          :sort-by="stations.sortBy.value"
          must-sort
          :loading="stations.loading.value"
          density="comfortable"
          item-value="id"
          :aria-label="`${name}: stations`"
          @update:page="(next: number) => (stations.page.value = next)"
          @update:items-per-page="(size: number) => (stations.limit.value = toPageSize(size))"
          @update:sort-by="(sortBy: SortItem[]) => (stations.sortBy.value = sortBy)"
        >
          <template #loading><loading-outline shape="table" /></template>
          <template v-for="h in STATION_HEADERS" :key="h.key" #[`header.${h.key}`]="{ column, getSortIcon }">
            <column-header :field="h.field" :sort-icon="column.sortable ? getSortIcon(column) : undefined" />
          </template>
          <template #[`item.name`]="{ item }">
            <copy-name :name="item.name"
              ><router-link class="entity-link" :to="{ name: 'station-detail', params: { stationId: item.id } }">{{
                item.name
              }}</router-link></copy-name
            >
          </template>
          <template #[`item.owner`]="{ item }">
            <copy-name :name="item.owner"
              ><router-link
                v-if="item.ownerId"
                class="entity-link"
                :to="{ name: 'faction-detail', params: { factionId: item.ownerId } }"
                >{{ item.owner }}</router-link
              ><template v-else>{{ item.owner }}</template></copy-name
            >
          </template>
        </v-data-table-server>
      </v-defaults-provider>
    </template>

    <h3 class="text-title-large mt-6 mb-2">Installations</h3>
    <p role="status" class="text-body-medium mb-2">{{ installationStatus }}</p>
    <template v-if="installations.total.value">
      <columns-help :fields="INSTALLATION_HEADERS.map((h) => h.field)" />
      <!-- Two tables on one page: each pagination landmark needs its own name -->
      <v-defaults-provider :defaults="{ VPagination: { ariaLabel: `${name}: installations pages` } }">
        <v-data-table-server
          mobile-breakpoint="sm"
          :headers="INSTALLATION_HEADERS"
          :items="installationRows"
          :items-length="installations.total.value"
          :page="installations.page.value"
          :items-per-page="installations.limit.value"
          :items-per-page-options="pageSizeOptions(installations.total.value)"
          :loading="installations.loading.value"
          density="comfortable"
          item-value="id"
          :aria-label="`${name}: installations`"
          @update:page="(next: number) => (installations.page.value = next)"
          @update:items-per-page="(size: number) => (installations.limit.value = toPageSize(size))"
        >
          <template #loading><loading-outline shape="table" /></template>
          <template v-for="h in INSTALLATION_HEADERS" :key="h.key" #[`header.${h.key}`]>
            <column-header :field="h.field" />
          </template>
          <template #[`item.name`]="{ item }"><copy-name :name="item.name" /></template>
          <template #[`item.owner`]="{ item }">
            <div class="owner">
              <span>
                <template v-if="item.owner"
                  ><copy-name :name="item.owner"
                    ><router-link
                      v-if="item.ownerId"
                      class="entity-link"
                      :to="{ name: 'faction-detail', params: { factionId: item.ownerId } }"
                      >{{ item.owner }}</router-link
                    ><template v-else>{{ item.owner }}</template></copy-name
                  ></template
                ><template v-else>Unknown</template>
                <span v-if="item.ownerSource" class="d-block text-body-small text-medium-emphasis">{{
                  item.ownerSource
                }}</span>
              </span>
              <v-btn
                v-if="canSetOwner"
                :icon="mdiPencil"
                variant="text"
                size="small"
                :aria-label="`Set the owner of ${item.name}`"
                :title="`Set the owner of ${item.name}`"
                @click="editing = item"
              />
            </div>
          </template>
          <template #[`item.lastSeen`]="{ item }"><updated-at :time="item.lastSeen" compact /></template>
        </v-data-table-server>
      </v-defaults-provider>
    </template>
    <p v-if="installations.total.value && !auth.authenticated" class="text-body-medium mt-2">
      Know who owns an installation? Log in to set its owner.
    </p>

    <installation-owner-dialog
      :installation="editing"
      :factions="factions"
      @close="editing = null"
      @saved="ownerSaved"
    />
  </section>
</template>

<script setup lang="ts">
import { mdiPencil } from '@mdi/js'
import { computed, shallowRef } from 'vue'
import { api, type Installation, type Station } from '@/api/client'
import LoadingOutline from '@/components/LoadingOutline.vue'
import ColumnHeader from '@/components/bgs/ColumnHeader.vue'
import ColumnsHelp from '@/components/bgs/ColumnsHelp.vue'
import CopyName from '@/components/bgs/CopyName.vue'
import InstallationOwnerDialog from '@/components/bgs/InstallationOwnerDialog.vue'
import UpdatedAt from '@/components/bgs/UpdatedAt.vue'
import { pageSizeOptions, type SortItem, toPageSize, usePagedList } from '@/composables/usePagedList'
import { FIELDS } from '@/fields'
import { useAuthStore } from '@/stores/auth'
import { useGameNamesStore } from '@/stores/gameNames'
import { formatCount, formatDistance } from '@/utils/bgs'

/** factions: those now in the system, which a logged-in commander can choose as an installation's owner */
const {
  systemId,
  name,
  factions = [],
} = defineProps<{ systemId: string; name: string; factions?: { id: string; name: string }[] }>()

// Sorted by the server: each key is one of the API's `sort` values
const STATION_HEADERS = [
  { title: FIELDS.station.label, field: FIELDS.station, key: 'name', sortable: true },
  { title: FIELDS.stationType.label, field: FIELDS.stationType, key: 'type', sortable: true },
  { title: FIELDS.stationOwner.label, field: FIELDS.stationOwner, key: 'owner', sortable: true },
  { title: FIELDS.distance.label, field: FIELDS.distance, key: 'distance', sortable: true },
]
const INSTALLATION_HEADERS = [
  { title: FIELDS.installation.label, field: FIELDS.installation, key: 'name', sortable: false },
  { title: FIELDS.installationKind.label, field: FIELDS.installationKind, key: 'identified', sortable: false },
  { title: FIELDS.owner.label, field: FIELDS.owner, key: 'owner', sortable: false },
  { title: FIELDS.lastSeen.label, field: FIELDS.lastSeen, key: 'lastSeen', sortable: false },
]

const names = useGameNamesStore()
const auth = useAuthStore()
// The server checks this too: any logged-in commander who isn't banned
const canSetOwner = computed(() => auth.authenticated && !auth.isBanned && factions.length > 0)
const editing = shallowRef<{ id: string; name: string; ownerId?: string | undefined } | null>(null)

function ownerSaved() {
  editing.value = null
  installations.reload()
}

// Before the lists: their first load runs as they are set up
const STATION_SORTS = ['name', 'type', 'owner', 'distance'] as const

/** The API's sort parameters for the table's order (by type when there is none). */
function stationSort(sortBy: SortItem[]): { sort: (typeof STATION_SORTS)[number]; order: 'asc' | 'desc' } {
  const [first] = sortBy
  const sort = STATION_SORTS.find((key) => key === first?.key) ?? 'type'
  return { sort, order: first?.order === 'desc' ? 'desc' : 'asc' }
}

// Orbital stations first, then planetary ports, then settlements, each by name
const stations = usePagedList<Station>(
  () => systemId,
  async (id, { page, limit, sortBy }, signal) => {
    const query = { systemId: [id], page, limit, ...stationSort(sortBy) }
    return (await api.GET('/ebgs/v6/stations', { params: { query }, signal })).data
  },
  { sortBy: [{ key: 'type', order: 'asc' }] },
)
const installations = usePagedList<Installation>(
  () => systemId,
  async (id, { page, limit }, signal) =>
    (await api.GET('/ebgs/v6/installations', { params: { query: { systemId: [id], page, limit } }, signal })).data,
)

const stationRows = computed(() =>
  stations.items.value.map((s) => ({
    id: s._id,
    name: s.name,
    type: s.type ? names.name('station', s.type) : 'Not known yet',
    owner: s.controlling_minor_faction_cased,
    ownerId: s.controlling_minor_faction_id ?? undefined,
    distance: s.distance_from_star === undefined ? 'Not known yet' : formatDistance(s.distance_from_star),
  })),
)
// What reported an installation's owner, in words
const OWNER_SOURCES = { conflict: 'From a conflict', commander: 'Set by a commander', none: '' } as const

const installationRows = computed(() =>
  installations.items.value.map((i) => ({
    id: i._id,
    name: i.name,
    identified: i.identified ? 'Yes, by a signal scan' : 'Not yet: named as a conflict stake',
    owner: i.controlling_minor_faction_cased,
    ownerId: i.controlling_minor_faction_id,
    ownerSource: OWNER_SOURCES[i.controlling_minor_faction_source ?? 'none'],
    lastSeen: i.last_seen,
  })),
)

function countStatus(list: typeof stations | typeof installations, noun: [string, string], none: string): string {
  if (list.loading.value && !list.total.value) return `Loading the ${noun[1]}…`
  if (list.failed.value) return `Could not load the ${noun[1]}. Try again later.`
  if (!list.total.value) return none
  const first = (list.page.value - 1) * list.limit.value + 1
  const last = first + list.items.value.length - 1
  const kind = list.total.value === 1 ? noun[0] : noun[1]
  return `${formatCount(list.total.value)} ${kind} that Elite BGS has seen: ${first} to ${last}.`
}

const stationStatus = computed(() =>
  countStatus(stations, ['station or settlement', 'stations and settlements'], 'Elite BGS has seen no stations here.'),
)
const installationStatus = computed(() =>
  countStatus(
    installations,
    ['installation', 'installations'],
    'No installations seen here yet. They are listed once a commander’s signal scan or a conflict names them.',
  ),
)
</script>

<style scoped>
.owner {
  display: flex;
  align-items: center;
  gap: 0.25rem;
}
.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
</style>
