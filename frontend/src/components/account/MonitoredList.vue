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

<!-- The logged-in user's monitored factions or systems on the home page: one panel each, whose
     title sums up the current state and whose body holds the full presence table -->
<template>
  <section :aria-labelledby="headingId" class="mb-8">
    <div class="d-flex flex-wrap align-start justify-space-between ga-4 mb-3">
      <h2 :id="headingId" class="text-headline-small">{{ FIELDS[field].label }}</h2>
      <entity-add :kind="kind" />
    </div>
    <p v-if="!entities.length" class="text-body-large">
      You don't monitor any {{ kind }} yet. Add one with the search box, or choose <code>Monitor {{ noun }}</code> on a
      {{ noun }}'s page.
    </p>
    <p v-else-if="failed" role="alert">Could not load your {{ kind }}. Try again later.</p>
    <v-expansion-panels v-else multiple variant="accordion">
      <v-expansion-panel v-for="item in items" :key="item.id">
        <v-expansion-panel-title>
          <span class="d-flex flex-column ga-1">
            <span class="text-title-medium">{{ item.name }}</span>
            <span class="text-body-medium summary">{{ item.summary }}</span>
          </span>
        </v-expansion-panel-title>
        <v-expansion-panel-text>
          <div class="d-flex flex-wrap ga-3 mb-3">
            <v-btn v-if="item.found" variant="outlined" color="primary" :to="item.to">Open {{ noun }} page</v-btn>
            <v-btn
              variant="text"
              :prepend-icon="mdiContentCopy"
              :aria-label="`Copy name: ${item.name}`"
              @click="clipboard.copy(item.name)"
              >Copy name</v-btn
            >
            <v-btn variant="text" :prepend-icon="mdiEyeOff" @click="remove(item)">Stop monitoring</v-btn>
          </div>
          <presence-panel v-if="item.found" :id="item.id" :kind="kind" :name="item.name" />
          <p v-else>This {{ noun }} is no longer in the database.</p>
        </v-expansion-panel-text>
      </v-expansion-panel>
    </v-expansion-panels>
    <p role="status" class="text-body-medium mt-2">{{ message }}</p>
  </section>
</template>

<script setup lang="ts">
import { mdiContentCopy, mdiEyeOff } from '@mdi/js'
import { computed, ref, shallowRef, watch } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import type { MonitoredEntity, MonitorKind } from '@/api/auth'
import type { Faction, System } from '@/api/client'
import { fetchFactions, fetchSystems } from '@/api/entities'
import EntityAdd from '@/components/account/EntityAdd.vue'
import PresencePanel from '@/components/account/PresencePanel.vue'
import { useLatestRequest } from '@/composables/useLatestRequest'
import { FIELDS } from '@/fields'
import { useAuthStore } from '@/stores/auth'
import { useClipboardStore } from '@/stores/clipboard'
import { useGameNamesStore } from '@/stores/gameNames'
import { countOf, formatCount } from '@/utils/bgs'

interface Item {
  id: string
  name: string
  summary: string
  found: boolean
  to: RouteLocationRaw
}

const { kind, entities } = defineProps<{ kind: MonitorKind; entities: MonitoredEntity[] }>()
const auth = useAuthStore()
const clipboard = useClipboardStore()
const names = useGameNamesStore()

const noun = computed(() => (kind === 'factions' ? 'faction' : 'system'))
const field = computed(() => (kind === 'factions' ? 'monitoredFactions' : 'monitoredSystems'))
const headingId = computed(() => `monitored-${kind}`)

// The current records, by id; reloaded when the monitored list changes
const records = shallowRef(new Map<string, Faction | System>())
const loading = ref(false)
const failed = ref(false)
const message = ref('')

const requests = useLatestRequest()
watch(
  () => entities.map((e) => e.id).join(),
  async (joined) => {
    const ids = joined ? joined.split(',') : []
    const signal = requests.start()
    loading.value = true
    try {
      const found: (Faction | System)[] =
        kind === 'factions' ? await fetchFactions(ids, { signal }) : await fetchSystems(ids, { signal })
      if (signal.aborted) return
      records.value = new Map(found.map((r) => [r._id, r]))
      failed.value = false
    } catch {
      if (!signal.aborted) failed.value = true
    } finally {
      if (!signal.aborted) loading.value = false
    }
  },
  { immediate: true },
)

function factionSummary(f: Faction) {
  return [
    names.name('government', f.government),
    names.name('superpower', f.allegiance),
    `present in ${countOf(f.faction_presence?.length ?? 0, 'system')}`,
  ].join(' · ')
}

function systemSummary(s: System) {
  return [
    s.controlling_minor_faction_cased ? `Controlled by ${s.controlling_minor_faction_cased}` : 'No controlling faction',
    names.name('state', s.state),
    `population ${formatCount(s.population ?? 0)}`,
  ].join(' · ')
}

const items = computed((): Item[] =>
  [...entities]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((e) => {
      const record = records.value.get(e.id)
      const summary = record
        ? kind === 'factions'
          ? factionSummary(record as Faction)
          : systemSummary(record as System)
        : loading.value
          ? 'Loading…'
          : 'No longer in the database'
      return {
        id: e.id,
        name: record?.name ?? e.name,
        summary,
        found: record !== undefined,
        to:
          kind === 'factions'
            ? { name: 'faction-detail', params: { factionId: e.id } }
            : { name: 'system-detail', params: { systemId: e.id } },
      }
    }),
)

async function remove(item: Item) {
  const ok = await auth.setMonitored(kind, item.id, false)
  message.value = ok
    ? `${item.name} is no longer monitored.`
    : `Could not stop monitoring ${item.name}. Try again later.`
}
</script>

<style scoped>
.summary {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
</style>
