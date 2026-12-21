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

<!-- The influence chart's data as tables, tick by tick: for a system, a row per tick with a column
     per faction; for a faction, a row per system that opens to that system's ticks -->
<template>
  <div v-if="system">
    <h3 class="text-title-medium mb-1">Influence at each tick</h3>
    <p class="text-body-medium mb-2">
      Newest first. Each value is the last one recorded before the next tick, with its change since the last tick the
      system was visited.
    </p>
    <!-- Wide with many factions: the region scrolls, and takes focus so keyboards can scroll it -->
    <section class="tick-scroll" tabindex="0" aria-label="Influence at each tick">
      <v-table density="compact">
        <caption class="d-sr-only">
          Influence of each faction at each tick, newest first
        </caption>
        <thead>
          <tr>
            <th scope="col">Tick (UTC)</th>
            <th v-for="column in system.factions" :key="column" scope="col" class="text-end">{{ column }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in system.rows" :key="String(row.tick)">
            <th scope="row" class="font-weight-regular text-no-wrap">{{ tickText(row.tick) }}</th>
            <td v-if="!row.visited" :colspan="system.factions.length" class="text-medium-emphasis">
              Not visited: no update arrived from this system before the next tick
            </td>
            <template v-else>
              <td v-for="column in system.factions" :key="column" class="text-end text-no-wrap">
                <template v-if="typeof cellOf(row, column) === 'object'">
                  {{ influenceText(cellOf(row, column)) }}
                  <span class="d-block text-body-small text-medium-emphasis">{{
                    changeText(cellOf(row, column))
                  }}</span>
                </template>
                <span v-else class="text-medium-emphasis">{{
                  cellOf(row, column) === 'absent' ? 'Not present' : 'No record yet'
                }}</span>
              </td>
            </template>
          </tr>
        </tbody>
      </v-table>
    </section>
    <p class="text-body-small text-medium-emphasis mt-1">
      “No record yet”: the faction was in the system, but its influence had not changed since before this period, so the
      period holds no value for it.
    </p>
  </div>
  <div v-else-if="faction">
    <v-data-table
      v-model:expanded="expanded"
      mobile-breakpoint="sm"
      :headers="FACTION_HEADERS"
      :items="factionRows"
      item-value="system"
      show-expand
      :items-per-page="-1"
      hide-default-footer
      density="compact"
      aria-label="Influence in each system: open a row for its ticks"
    >
      <template #[`item.data-table-expand`]="{ item, internalItem, isExpanded, toggleExpand }">
        <v-btn
          :icon="isExpanded(internalItem) ? '$collapse' : '$expand'"
          size="small"
          variant="text"
          :aria-label="`Ticks in ${item.system}`"
          :aria-expanded="isExpanded(internalItem)"
          @click.stop="toggleExpand(internalItem)"
        />
      </template>
      <template #expanded-row="{ columns, item }">
        <tr>
          <td :colspan="columns.length" class="pb-3">
            <v-table density="compact">
              <caption class="d-sr-only">
                {{
                  `Influence in ${item.system} at each tick with a record, newest first`
                }}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Tick (UTC)</th>
                  <th scope="col" class="text-end">Influence</th>
                  <th scope="col" class="text-end">Change</th>
                  <th scope="col">State</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="tick in item.summary.series" :key="String(tick.tick)">
                  <th scope="row" class="font-weight-regular text-no-wrap">{{ tickText(tick.tick) }}</th>
                  <td class="text-end">{{ tick.influence === null ? 'Left' : percentText(tick.influence) }}</td>
                  <td class="text-end">{{ tick.change === null ? '' : pointsText(tick.change) }}</td>
                  <td>{{ tick.influence === null ? '' : names.name('state', tick.state) }}</td>
                </tr>
              </tbody>
            </v-table>
          </td>
        </tr>
      </template>
    </v-data-table>
  </div>
</template>

<script setup lang="ts">
import { type FactionSystemSummary, formatUtc, type SystemTickRow, type SystemTickTable, type TickCell } from '@charts'
import { computed, ref } from 'vue'
import { useGameNamesStore } from '@/stores/gameNames'
import { formatInfluence } from '@/utils/bgs'

const { system = undefined, faction = undefined } = defineProps<{
  system?: SystemTickTable
  faction?: FactionSystemSummary[]
}>()

const names = useGameNamesStore()
const expanded = ref<string[]>([])

function tickText(tick: number | null): string {
  return tick === null ? 'Before the first tick known' : formatUtc(tick)
}
function percentText(influence: number): string {
  return formatInfluence(influence / 100)
}
function pointsText(change: number): string {
  return `${change >= 0 ? '+' : ''}${change.toFixed(2)} points`
}
function cellOf(row: SystemTickRow, faction: string): TickCell {
  return row.cells[faction] ?? 'absent'
}
function influenceText(cell: TickCell): string {
  return typeof cell === 'object' ? percentText(cell.influence) : ''
}
function changeText(cell: TickCell): string {
  return typeof cell === 'object' && cell.change !== null ? pointsText(cell.change) : ''
}

interface FactionRow {
  system: string
  start: string
  lowest: string
  highest: string
  latest: string
  change: string
  ticks: number
  summary: FactionSystemSummary
}

function orNone(value: number | null, format: (n: number) => string): string {
  return value === null ? '' : format(value)
}

const factionRows = computed((): FactionRow[] =>
  (faction ?? []).map((s) => ({
    system: s.system,
    start: orNone(s.start, percentText),
    lowest: orNone(s.lowest, percentText),
    highest: orNone(s.highest, percentText),
    latest: s.latest === null ? 'Left' : percentText(s.latest),
    change: orNone(s.change, pointsText),
    ticks: s.ticks,
    summary: s,
  })),
)

// Sorts by the number behind each formatted value; systems the faction left sort lowest
function byNumber(key: 'start' | 'lowest' | 'highest' | 'latest' | 'change') {
  return (a: FactionRow, b: FactionRow) => (a.summary[key] ?? -Infinity) - (b.summary[key] ?? -Infinity)
}

const FACTION_HEADERS = [
  { title: 'System', key: 'system' },
  { title: 'At the start', key: 'start', align: 'end' as const, sortRaw: byNumber('start') },
  { title: 'Lowest', key: 'lowest', align: 'end' as const, sortRaw: byNumber('lowest') },
  { title: 'Highest', key: 'highest', align: 'end' as const, sortRaw: byNumber('highest') },
  { title: 'Latest', key: 'latest', align: 'end' as const, sortRaw: byNumber('latest') },
  { title: 'Change', key: 'change', align: 'end' as const, sortRaw: byNumber('change') },
  { title: 'Ticks with a record', key: 'ticks', align: 'end' as const },
  { title: 'Ticks', key: 'data-table-expand', sortable: false },
]
</script>

<style scoped>
.tick-scroll {
  overflow-x: auto;
}

.tick-scroll :deep(.v-table__wrapper) {
  overflow: visible;
}
</style>
