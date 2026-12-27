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

<!-- Squadron planning: for each faction the logged-in user's squadron supports, what helps it in
     each of its systems; for each faction it works against, what brings it down or locks it -->
<template>
  <v-container>
    <h1 class="text-headline-large mb-4">Squadron</h1>

    <template v-if="!auth.loaded" />
    <login-prompt v-else-if="!auth.user"
      >Log in to plan for the factions your squadron supports and opposes.</login-prompt
    >
    <template v-else>
      <p class="mb-2 intro">
        Suggestions for each system of the factions you chose on your
        <router-link class="entity-link" :to="{ name: 'profile-data' }">profile</router-link>: how to help the factions
        you support, and how to bring down or lock the influence of your enemies. They follow the rules in Cmdr
        Purrfect's
        <a class="entity-link" href="https://sinc.science/bgsguide.pdf" target="_blank" rel="noopener noreferrer"
          >Complete BGS Guide</a
        >, summarised in our own words.
      </p>
      <p class="mb-6 intro text-body-medium">
        They're a guide, not a promise: the background simulation has hidden values, and influence changes only at the
        daily tick, so check what changed after each one. Crimes carry fines, bounties and notoriety in the game.
      </p>

      <p v-if="!supported.length && !enemies.length" class="text-body-large">
        You haven't chosen any factions yet. Choose them on your
        <router-link class="entity-link" :to="{ name: 'profile-data' }">profile</router-link>.
      </p>

      <template v-for="group in groups" :key="group.side">
        <section v-if="group.factions.length" :aria-labelledby="`squadron-${group.side}`" class="mb-8">
          <h2 :id="`squadron-${group.side}`" class="text-headline-small mb-3">{{ group.heading }}</h2>
          <v-expansion-panels multiple variant="accordion">
            <v-expansion-panel v-for="faction in group.factions" :key="faction.id">
              <v-expansion-panel-title>
                <span class="text-title-medium">{{ faction.name }}</span>
                <v-chip v-if="faction.primary" size="small" variant="tonal" color="primary" class="ms-2"
                  >Primary</v-chip
                >
              </v-expansion-panel-title>
              <v-expansion-panel-text>
                <v-btn
                  variant="outlined"
                  color="primary"
                  class="mb-4"
                  :to="{ name: 'faction-detail', params: { factionId: faction.id } }"
                  >Open faction page</v-btn
                >
                <squadron-faction-plan :id="faction.id" :name="faction.name" :side="group.side" :sides="sides" />
              </v-expansion-panel-text>
            </v-expansion-panel>
          </v-expansion-panels>
        </section>
      </template>
    </template>
  </v-container>
</template>

<script setup lang="ts">
import { useHead } from '@unhead/vue'
import { computed } from 'vue'
import type { SupportedEntity } from '@/api/auth'
import LoginPrompt from '@/components/account/LoginPrompt.vue'
import SquadronFactionPlan from '@/components/account/SquadronFactionPlan.vue'
import { useAuthStore } from '@/stores/auth'
import { type Side, sidesOf } from '@/utils/squadron'

useHead({ title: 'Squadron' })
const auth = useAuthStore()

const supported = computed((): SupportedEntity[] => {
  const { primary, supported: others } = auth.squadron
  return primary ? [primary, ...others] : others
})
const enemies = computed(() => auth.squadron.enemies)
const sides = computed(() => sidesOf(supported.value, enemies.value))

const groups = computed((): { side: Side; heading: string; factions: SupportedEntity[] }[] => [
  { side: 'supported', heading: 'Factions you support', factions: supported.value },
  { side: 'enemy', heading: 'Enemy factions', factions: enemies.value },
])
</script>

<style scoped>
.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}

.intro {
  max-width: 860px;
}
</style>
