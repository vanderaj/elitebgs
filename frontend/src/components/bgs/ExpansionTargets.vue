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

<!-- Where the system's controlling faction could expand to (upstream #109). Loaded when the
     panel is first opened, so the page itself doesn't wait for it. -->
<template>
  <section aria-labelledby="expansion-targets">
    <h2 id="expansion-targets" class="text-headline-small mb-4">Expansion targets</h2>
    <v-expansion-panels v-model="open" variant="accordion">
      <v-expansion-panel value="targets">
        <v-expansion-panel-title>Where the controlling faction could expand to</v-expansion-panel-title>
        <v-expansion-panel-text>
          <p v-if="loading" role="status">Finding targets…</p>
          <p v-else-if="failed" role="status">The targets could not be loaded. Try again later.</p>
          <p v-else-if="!result" role="status">
            Expansion targets need the system's coordinates and its controlling faction, and this system is missing one.
          </p>
          <template v-else>
            <p class="mb-2">{{ likelySummary(result) }}</p>
            <p class="text-body-small mb-4">
              Expansion looks for a target within {{ result.range }} ly of the system along each axis, and after a
              misfire within {{ result.extendedRange }} ly. Retreats are known only from when Elite BGS started tracking
              the faction.
            </p>
            <columns-help :fields="HEADERS.map((h) => h.field)" />
            <v-data-table
              mobile-breakpoint="sm"
              :headers="HEADERS"
              :items="result.targets"
              :sort-by="[{ key: 'distance', order: 'asc' }]"
              :items-per-page="10"
              density="compact"
              item-value="_id"
              no-data-text="None"
            >
              <template v-for="h in HEADERS" :key="h.key" #[`header.${h.key}`]="{ column, getSortIcon }">
                <column-header :field="h.field" :sort-icon="column.sortable ? getSortIcon(column) : undefined" />
              </template>
              <template #[`item.name`]="{ item }">
                <copy-name :name="item.name"
                  ><router-link class="entity-link" :to="{ name: 'system-detail', params: { systemId: item._id } }">{{
                    item.name
                  }}</router-link></copy-name
                >
              </template>
              <template #[`item.distance`]="{ item }">{{
                item.distance.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
              }}</template>
              <template #[`item.controlling_minor_faction`]="{ item }">
                <copy-name
                  v-if="item.controlling_minor_faction_id && item.controlling_minor_faction"
                  :name="item.controlling_minor_faction"
                  ><router-link
                    class="entity-link"
                    :to="{ name: 'faction-detail', params: { factionId: item.controlling_minor_faction_id } }"
                    >{{ item.controlling_minor_faction }}</router-link
                  ></copy-name
                >
              </template>
              <template #[`item.notes`]="{ item }">{{ targetNotes(item) }}</template>
            </v-data-table>
          </template>
        </v-expansion-panel-text>
      </v-expansion-panel>
    </v-expansion-panels>
  </section>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import type { ExpansionTargets } from '@/api/client'
import { fetchExpansionTargets } from '@/api/entities'
import ColumnHeader from '@/components/bgs/ColumnHeader.vue'
import ColumnsHelp from '@/components/bgs/ColumnsHelp.vue'
import CopyName from '@/components/bgs/CopyName.vue'
import { useLatestRequest } from '@/composables/useLatestRequest'
import { FIELDS } from '@/fields'
import { likelySummary, targetNotes } from '@/utils/expansion'

const { systemId } = defineProps<{ systemId: string }>()

const HEADERS = [
  { title: FIELDS.system.label, field: FIELDS.system, key: 'name', sortable: true },
  {
    title: FIELDS.targetDistance.label,
    field: FIELDS.targetDistance,
    key: 'distance',
    sortable: true,
    align: 'end' as const,
  },
  {
    title: FIELDS.factionCount.label,
    field: FIELDS.factionCount,
    key: 'factions',
    sortable: true,
    align: 'end' as const,
  },
  {
    title: FIELDS.controllingFaction.label,
    field: FIELDS.controllingFaction,
    key: 'controlling_minor_faction',
    sortable: false,
  },
  { title: FIELDS.targetNotes.label, field: FIELDS.targetNotes, key: 'notes', sortable: false },
]

const open = ref<string | undefined>()
const result = ref<ExpansionTargets | null>(null)
const loading = ref(false)
const failed = ref(false)
let loadedFor: string | undefined
const requests = useLatestRequest()

// Loads when the panel is first opened, and again for a new system (the page is reused)
async function load() {
  if (open.value !== 'targets' || loadedFor === systemId) return
  loadedFor = systemId
  const signal = requests.start()
  loading.value = true
  failed.value = false
  const answer = await fetchExpansionTargets(systemId, { signal }).catch(() => undefined)
  if (signal.aborted) return
  loading.value = false
  if (answer === undefined) {
    failed.value = true
    loadedFor = undefined
  } else {
    result.value = answer
  }
}

watch(open, load)
watch(
  () => systemId,
  () => {
    requests.cancel()
    result.value = null
    loading.value = false
    loadedFor = undefined
    void load()
  },
)
</script>

<style scoped>
.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
</style>
