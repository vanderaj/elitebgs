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

<!-- The home page's summary of what the last tick did to what the user monitors: influence moves,
     new pending states, conflicts and warnings, each a list that shows the first few -->
<template>
  <section aria-labelledby="tick-digest" class="mb-8">
    <h2 id="tick-digest" class="text-headline-small mb-2">Since the last tick</h2>
    <p role="status" class="text-body-medium mb-4">{{ status }}</p>
    <loading-outline v-if="!digest && !failed && ticks.current" shape="cards" />
    <v-row v-if="digest" dense>
      <v-col v-for="part in parts" :key="part.key" cols="12" md="6">
        <v-card variant="tonal" class="h-100 pa-4">
          <h3 class="text-title-medium mb-2">
            <v-icon :icon="part.icon" size="small" class="me-1" aria-hidden="true" />{{ part.title }}
            <span class="text-medium-emphasis">({{ formatCount(part.count) }})</span>
          </h3>
          <p v-if="!part.count" class="text-body-medium text-medium-emphasis">{{ part.none }}</p>
          <ul v-else class="digest-list">
            <!-- Influence moves -->
            <template v-if="part.key === 'moves'">
              <li v-for="m in shown(part.key, digest.moves)" :key="key(m.observation)">
                <observation-links :observation="m.observation" />:
                <v-icon :icon="m.points > 0 ? mdiArrowUp : mdiArrowDown" size="x-small" aria-hidden="true" />
                {{ m.points > 0 ? 'up' : 'down' }} {{ Math.abs(m.points).toFixed(2) }} points to
                {{ formatInfluence(m.observation.influence) }}
              </li>
            </template>
            <!-- New pending states -->
            <template v-else-if="part.key === 'pending'">
              <li v-for="p in shown(part.key, digest.newPending)" :key="key(p.observation)">
                <observation-links :observation="p.observation" />: <state-chips :states="p.states" class="d-inline" />
              </li>
            </template>
            <!-- Conflicts -->
            <template v-else-if="part.key === 'conflicts'">
              <li v-for="c in shown(part.key, digest.conflicts)" :key="`${c.systemId}:${c.sides[0].name}`">
                {{ CONFLICT_NAMES[c.type] ?? c.type }}{{ c.status === 'pending' ? ' (pending)' : '' }} in
                <copy-name :name="c.system"
                  ><router-link class="entity-link" :to="systemRoute(c.systemId)">{{
                    c.system
                  }}</router-link></copy-name
                >:
                <template v-for="(side, i) in c.sides" :key="side.name">
                  <template v-if="i > 0"> v </template>
                  <copy-name :name="side.name"
                    ><router-link v-if="side.id" class="entity-link" :to="factionRoute(side.id)">{{
                      side.name
                    }}</router-link
                    ><template v-else>{{ side.name }}</template></copy-name
                  >
                  <template v-if="side.daysWon !== undefined"> ({{ countOf(side.daysWon, 'day') }} won)</template>
                </template>
                <template v-if="c.stake">, over <copy-name :name="c.stake" /></template>
              </li>
            </template>
            <!-- Warnings -->
            <template v-else>
              <li v-for="w in shown(part.key, digest.warnings)" :key="`${key(w.observation)}:${w.warning.kind}`">
                <observation-links :observation="w.observation" />: <strong>{{ w.warning.label }}</strong>.
                {{ w.warning.detail }}
              </li>
            </template>
          </ul>
          <v-btn
            v-if="part.count > SHOWN"
            variant="text"
            color="primary"
            class="mt-1"
            :aria-expanded="expanded.has(part.key)"
            :aria-label="
              expanded.has(part.key)
                ? `Show fewer ${part.title.toLowerCase()}`
                : `Show all ${formatCount(part.count)} ${part.title.toLowerCase()}`
            "
            @click="toggle(part.key)"
          >
            {{ expanded.has(part.key) ? 'Show fewer' : `Show all ${formatCount(part.count)}` }}
          </v-btn>
        </v-card>
      </v-col>
    </v-row>
  </section>
</template>

<script setup lang="ts">
import { mdiAlertOutline, mdiArrowDown, mdiArrowUp, mdiChartLine, mdiClockAlertOutline, mdiSwordCross } from '@mdi/js'
import { computed, ref, shallowRef, watch } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import type { MonitoredEntity } from '@/api/auth'
import type { Faction, System } from '@/api/client'
import { fetchFactionHistoryEntries, fetchFactions, fetchSystemWithFactionHistory } from '@/api/entities'
import LoadingOutline from '@/components/LoadingOutline.vue'
import ObservationLinks from '@/components/account/ObservationLinks.vue'
import StateChips from '@/components/bgs/StateChips.vue'
import CopyName from '@/components/bgs/CopyName.vue'
import { useLatestRequest } from '@/composables/useLatestRequest'
import { useTicksStore } from '@/stores/ticks'
import { countOf, formatCount, formatInfluence } from '@/utils/bgs'
import { factionObservations, type Observation, systemObservations, type TickDigest, tickDigest } from '@/utils/digest'
import { formatUtcDateTime } from '@/utils/time'

const { factions, systems } = defineProps<{ factions: MonitoredEntity[]; systems: MonitoredEntity[] }>()

// How many lines each list shows before "Show all"
const SHOWN = 8
// The window before the tick that each faction's and system's last value comes from, as on a
// faction's page: two days keeps big factions under the API's history limit
const BEFORE_TICK_MS = 2 * 24 * 60 * 60 * 1000
const CONFLICT_NAMES: Record<string, string> = { war: 'War', civilwar: 'Civil war', election: 'Election' }

const ticks = useTicksStore()
// What was loaded for the latest tick; the digest is worked out from it, so hiding a system
// changes it without loading again
const loadedData = shallowRef<{
  factions: Faction[]
  historyOf: Map<string, Awaited<ReturnType<typeof fetchFactionHistoryEntries>>>
  systems: System[]
  tick: string
} | null>(null)
const loading = ref(false)
const failed = ref(false)
const expanded = ref(new Set<string>())

function factionRoute(id: string): RouteLocationRaw {
  return { name: 'faction-detail', params: { factionId: id } }
}
function systemRoute(id: string): RouteLocationRaw {
  return { name: 'system-detail', params: { systemId: id } }
}
function key(o: Observation): string {
  return `${o.factionId}:${o.systemId}`
}

const requests = useLatestRequest()
// Separate sources, each compared by value: a new list with the same ids (the user reloaded after
// hiding systems) loads nothing again
watch(
  [() => factions.map((f) => f.id).join(), () => systems.map((s) => s.id).join(), () => ticks.current?.time],
  async ([factionIds, systemIds, tick]) => {
    if (!tick) return
    const signal = requests.start()
    loading.value = true
    const tickMs = Date.parse(tick)
    const window = { timeMin: tickMs - BEFORE_TICK_MS, timeMax: tickMs - 1, signal }
    const fIds = factionIds ? factionIds.split(',') : []
    const sIds = systemIds ? systemIds.split(',') : []
    try {
      const [found, histories, foundSystems] = await Promise.all([
        fetchFactions(fIds, { signal }),
        // Without its history a faction still counts, with no moves known
        Promise.all(fIds.map((id) => fetchFactionHistoryEntries(id, window).catch(() => []))),
        Promise.all(sIds.map((id) => fetchSystemWithFactionHistory(id, window))),
      ])
      if (signal.aborted) return
      const historyOf = new Map(fIds.map((id, i) => [id, histories[i] ?? []]))
      loadedData.value = {
        factions: found,
        historyOf,
        systems: foundSystems.flatMap((s) => (s ? [s] : [])),
        tick,
      }
      failed.value = false
    } catch {
      if (!signal.aborted) failed.value = true
    } finally {
      if (!signal.aborted) loading.value = false
    }
  },
  { immediate: true },
)

// A monitored faction's hidden systems are left out; a system monitored on its own still counts
const digest = computed((): TickDigest | null => {
  const data = loadedData.value
  if (!data) return null
  const hiddenOf = new Map(factions.map((f) => [f.id, new Set(f.hidden_systems ?? [])]))
  return tickDigest(
    [
      ...data.factions.map((f) => {
        const hidden = hiddenOf.get(f._id)
        const shown = hidden?.size
          ? { ...f, faction_presence: f.faction_presence?.filter((p) => !hidden.has(p.system_id)) }
          : f
        return factionObservations(shown, data.historyOf.get(f._id) ?? [], data.tick)
      }),
      ...data.systems.map((s) => systemObservations(s, data.tick)),
    ],
    data.tick,
  )
})

const status = computed(() => {
  const tick = ticks.current?.time
  if (!tick) return 'No tick known yet.'
  if (failed.value) return 'Could not load what changed. Try again later.'
  if (loading.value || !digest.value) return 'Loading what changed…'
  const { updated, total } = digest.value
  const since = `Since the tick at ${formatUtcDateTime(tick)} UTC`
  if (!total) return `${since}: nothing to show for what you monitor.`
  return updated === total
    ? `${since}: all ${countOf(total, 'system')} updated.`
    : `${since}: ${formatCount(updated)} of ${countOf(total, 'system')} updated. The rest still show their values from before it.`
})

const parts = computed(() => {
  const d = digest.value
  if (!d) return []
  return [
    {
      key: 'moves',
      title: 'Influence moves',
      icon: mdiChartLine,
      count: d.moves.length,
      none: 'No influence has changed since the tick yet.',
    },
    {
      key: 'pending',
      title: 'New pending states',
      icon: mdiClockAlertOutline,
      count: d.newPending.length,
      none: 'No new pending states since the tick.',
    },
    {
      key: 'conflicts',
      title: 'Conflicts',
      icon: mdiSwordCross,
      count: d.conflicts.length,
      none: 'No wars or elections.',
    },
    {
      key: 'warnings',
      title: 'Warnings',
      icon: mdiAlertOutline,
      count: d.warnings.length,
      none: 'Nothing close to Expansion, a coup, Retreat or a conflict.',
    },
  ]
})

function shown<T>(part: string, list: T[]): T[] {
  return expanded.value.has(part) ? list : list.slice(0, SHOWN)
}

function toggle(part: string) {
  const next = new Set(expanded.value)
  if (next.has(part)) next.delete(part)
  else next.add(part)
  expanded.value = next
}
</script>

<style scoped>
.digest-list {
  padding: 0;
  list-style: none;
}

.digest-list > li {
  padding: 4px 0;
}

.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
</style>
