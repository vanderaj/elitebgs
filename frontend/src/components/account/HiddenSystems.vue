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

<!-- For a faction the user monitors: how many of its systems they hide, a button to show them for
     now, and a dialog to choose which to hide. A faction in hundreds of systems may matter in a
     few: "Hide all", then tick the few. -->
<template>
  <div v-if="auth.isMonitored('factions', factionId)" class="hidden-systems d-flex flex-wrap align-center ga-2">
    <p role="status" class="text-body-medium">{{ summary }}</p>
    <v-btn
      v-if="hidden.size"
      variant="text"
      color="primary"
      :prepend-icon="showHidden ? mdiEyeOff : mdiEye"
      :aria-pressed="showHidden"
      @click="showHidden = !showHidden"
      >{{ showHidden ? 'Hide them' : 'Show them' }}</v-btn
    >
    <v-btn variant="outlined" color="primary" :prepend-icon="mdiFilterCogOutline" @click="openDialog"
      >Choose systems</v-btn
    >

    <v-dialog v-model="open" max-width="640" scrollable>
      <v-card>
        <v-card-title class="text-wrap">
          <h2 class="text-title-large">Systems of {{ factionName }} to show</h2>
        </v-card-title>
        <v-card-text>
          <p class="text-body-medium mb-3">
            Untick the systems you don't need; they are left out of this faction's tables, charts and the home page's
            summary of the last tick. Systems it expands into later are shown.
          </p>
          <v-text-field
            v-model="filter"
            type="search"
            label="Filter systems"
            autocomplete="off"
            clearable
            :prepend-inner-icon="mdiFilterVariant"
            hide-details
            class="mb-2"
          />
          <div class="d-flex flex-wrap align-center ga-2 mb-2">
            <v-btn variant="tonal" size="small" @click="setAll(true)">Show {{ allLabel }}</v-btn>
            <v-btn variant="tonal" size="small" @click="setAll(false)">Hide {{ allLabel }}</v-btn>
            <span role="status" class="text-body-small text-medium-emphasis"
              >{{ formatCount(shownCount) }} of {{ countOf(systems.length, 'system') }} shown</span
            >
          </div>
          <ul class="hidden-systems__list" :aria-label="`Systems of ${factionName}`">
            <li v-for="system in listed" :key="system.id">
              <v-checkbox
                :model-value="!draft.has(system.id)"
                density="compact"
                hide-details
                :label="`${system.name} (${formatInfluence(system.influence)})`"
                @update:model-value="(on: boolean | null) => setOne(system.id, on === true)"
              />
            </li>
          </ul>
          <p v-if="matching.length > LISTED" class="text-body-small text-medium-emphasis mt-2">
            Showing the first {{ LISTED }} of {{ formatCount(matching.length) }}, by influence. Filter to find the
            others; Show and Hide apply to all {{ formatCount(matching.length) }}.
          </p>
        </v-card-text>
        <v-card-actions>
          <span role="status" class="text-body-medium ms-2">{{ message }}</span>
          <v-spacer />
          <v-btn variant="text" @click="open = false">Cancel</v-btn>
          <v-btn variant="flat" color="primary" :loading="saving" @click="save">Save</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import { mdiEye, mdiEyeOff, mdiFilterCogOutline, mdiFilterVariant } from '@mdi/js'
import { computed, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { countOf, formatCount, formatInfluence } from '@/utils/bgs'

export interface FactionSystem {
  id: string
  name: string
  influence: number
}

const { factionId, factionName, systems } = defineProps<{
  factionId: string
  factionName: string
  /** every system the faction is in */
  systems: FactionSystem[]
}>()
/** whether the hidden systems are shown for now (not saved) */
const showHidden = defineModel<boolean>('showHidden', { default: false })

// The dialog lists this many at once: a faction in 1,500 systems is filtered, not scrolled
const LISTED = 200

const auth = useAuthStore()
const hidden = computed(() => new Set(auth.hiddenSystems(factionId)))
// Hidden ids of systems the faction has left still count in the list, not in the summary
const hiddenHere = computed(() => systems.filter((s) => hidden.value.has(s.id)).length)

const summary = computed(() =>
  hiddenHere.value
    ? `${formatCount(hiddenHere.value)} of ${countOf(systems.length, 'system')} hidden${showHidden.value ? ', shown for now' : ''}.`
    : 'All systems shown.',
)

const open = ref(false)
const filter = ref<string | null>('')
const draft = ref(new Set<string>())
const saving = ref(false)
const message = ref('')

const byInfluence = computed(() => [...systems].sort((a, b) => b.influence - a.influence))
const matching = computed(() => {
  const text = (filter.value ?? '').trim().toLowerCase()
  return text ? byInfluence.value.filter((s) => s.name.toLowerCase().includes(text)) : byInfluence.value
})
const listed = computed(() => matching.value.slice(0, LISTED))
const allLabel = computed(() =>
  (filter.value ?? '').trim() ? `these ${formatCount(matching.value.length)}` : `all ${formatCount(systems.length)}`,
)
const shownCount = computed(() => systems.filter((s) => !draft.value.has(s.id)).length)

function openDialog() {
  draft.value = new Set(hidden.value)
  filter.value = ''
  message.value = ''
  open.value = true
}

function setOne(id: string, shown: boolean) {
  const next = new Set(draft.value)
  if (shown) next.delete(id)
  else next.add(id)
  draft.value = next
}

function setAll(shown: boolean) {
  const next = new Set(draft.value)
  for (const s of matching.value) {
    if (shown) next.delete(s.id)
    else next.add(s.id)
  }
  draft.value = next
}

async function save() {
  saving.value = true
  // Only systems the faction is in: ids of systems it has left drop out
  const inFaction = new Set(systems.map((s) => s.id))
  const ok = await auth.setHiddenSystems(
    factionId,
    [...draft.value].filter((id) => inFaction.has(id)),
  )
  saving.value = false
  if (ok) open.value = false
  else message.value = 'Could not save. Try again later.'
}
</script>

<style scoped>
.hidden-systems__list {
  padding: 0;
  list-style: none;
}
</style>
