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

<!-- The Profile page's squadron section: the primary faction, up to ten more supported factions,
     and up to ten enemy factions, which the Squadron page plans for -->
<template>
  <section aria-labelledby="profile-squadron" class="mb-8">
    <h2 id="profile-squadron" class="text-headline-small mb-2">Squadron</h2>
    <p class="mb-2">
      Choose the factions your squadron supports, and the factions it works against. The
      <router-link class="entity-link" :to="{ name: 'squadron' }">Squadron page</router-link> then suggests what to do
      in each of their systems. A squadron isn't a faction: only factions have influence in a system, so pick the
      in-game factions you back. A faction can only be on one side.
    </p>

    <div v-for="list in lists" :key="list.side" class="mb-6">
      <h3 class="text-title-large mb-1">{{ list.heading }}</h3>
      <p class="text-body-medium text-medium-emphasis mb-2">{{ list.hint }}</p>
      <v-list v-if="list.factions.length" density="compact" class="squadron-list" :aria-label="list.heading">
        <v-list-item v-for="faction in list.factions" :key="faction.id">
          <router-link class="entity-link" :to="{ name: 'faction-detail', params: { factionId: faction.id } }">{{
            faction.name
          }}</router-link>
          <template #append>
            <v-btn
              variant="text"
              size="small"
              :icon="mdiDelete"
              :aria-label="`Remove ${faction.name} from ${list.noun}`"
              :title="`Remove ${faction.name} from ${list.noun}`"
              :disabled="disabled"
              @click="remove(list.side, faction)"
            />
          </template>
        </v-list-item>
      </v-list>
      <faction-add
        v-if="list.factions.length < list.max"
        :label="list.pickLabel"
        :disabled="disabled"
        @pick="add(list.side, $event)"
      />
    </div>
    <p role="status" class="text-body-medium">{{ message }}</p>
  </section>
</template>

<script setup lang="ts">
import { mdiDelete } from '@mdi/js'
import { computed, ref } from 'vue'
import type { MonitoredEntity, SquadronChoice } from '@/api/auth'
import FactionAdd from '@/components/account/FactionAdd.vue'
import type { NameOption } from '@/composables/useNameSearch'
import { useAuthStore } from '@/stores/auth'
import { MAX_ENEMIES, MAX_SUPPORTED } from '@/utils/squadron'

type ListSide = 'primary' | 'supported' | 'enemy'

const auth = useAuthStore()
const saving = ref(false)
const message = ref('')
const disabled = computed(() => auth.isBanned || saving.value)

const lists = computed(() => {
  const { primary, supported, enemies } = auth.squadron
  return [
    {
      side: 'primary' as const,
      heading: 'Primary faction',
      noun: 'the primary faction',
      hint: 'The faction your squadron backs first. It is listed first, and never given harmful suggestions.',
      pickLabel: 'Choose the primary faction',
      factions: primary ? [primary] : [],
      max: 1,
    },
    {
      side: 'supported' as const,
      heading: `Supported factions (${supported.length} of ${MAX_SUPPORTED})`,
      noun: 'supported factions',
      hint: 'Other factions you help. They get strategies to help them, and are never given harmful suggestions.',
      pickLabel: 'Add a supported faction',
      factions: supported,
      max: MAX_SUPPORTED,
    },
    {
      side: 'enemy' as const,
      heading: `Enemy factions (${enemies.length} of ${MAX_ENEMIES})`,
      noun: 'enemy factions',
      hint: 'Factions to bring down: they get ways to lower their influence or lock it in place.',
      pickLabel: 'Add an enemy faction',
      factions: enemies,
      max: MAX_ENEMIES,
    },
  ]
})

const SIDE_NAME: Record<ListSide, string> = {
  primary: 'your primary faction',
  supported: 'a supported faction',
  enemy: 'on your enemy list',
}

function current(): SquadronChoice {
  const { primary, supported, enemies } = auth.squadron
  return { primary: primary?.id ?? null, supported: supported.map((f) => f.id), enemies: enemies.map((f) => f.id) }
}

async function save(choice: SquadronChoice, done: string, failed: string) {
  saving.value = true
  const ok = await auth.setSquadron(choice)
  saving.value = false
  message.value = ok ? done : failed
}

async function add(side: ListSide, option: NameOption) {
  const already = auth.squadronSide(option.id)
  if (already === side) {
    message.value = `${option.name} is already ${SIDE_NAME[side]}.`
    return
  }
  // Moving between the primary and the other supported factions is fine; across sides isn't
  const crossing = already !== null && (already === 'enemy' || side === 'enemy')
  if (crossing) {
    message.value = `${option.name} is ${SIDE_NAME[already]}. Remove it there first.`
    return
  }
  const choice = current()
  if (side === 'primary') {
    choice.primary = option.id
    choice.supported = choice.supported.filter((id) => id !== option.id)
  } else if (side === 'supported') {
    if (already === 'primary') choice.primary = null
    choice.supported.push(option.id)
  } else {
    choice.enemies.push(option.id)
  }
  await save(
    choice,
    `Saved: ${option.name} is now ${SIDE_NAME[side]}.`,
    `Could not save ${option.name}. Try again later.`,
  )
}

async function remove(side: ListSide, faction: MonitoredEntity) {
  const choice = current()
  if (side === 'primary') choice.primary = null
  else if (side === 'supported') choice.supported = choice.supported.filter((id) => id !== faction.id)
  else choice.enemies = choice.enemies.filter((id) => id !== faction.id)
  await save(choice, `Removed ${faction.name}.`, `Could not remove ${faction.name}. Try again later.`)
}
</script>

<style scoped>
.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}

.squadron-list {
  max-width: 560px;
}
</style>
