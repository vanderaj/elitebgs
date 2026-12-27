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

<!-- The home page: an introduction, a search for systems, factions and stations, and for a
     logged-in user what the last tick did to the factions and systems they monitor, then each of them -->
<template>
  <v-container :class="{ 'page-wide': monitoring }">
    <h1 class="text-headline-large mb-4">Elite BGS</h1>
    <p class="text-body-large mb-6">
      Elite BGS tracks the Elite Dangerous background simulation: factions, systems and stations, and their history.
      Search the <router-link class="entity-link" :to="{ name: 'systems' }">systems</router-link>,
      <router-link class="entity-link" :to="{ name: 'factions' }">factions</router-link> or
      <router-link class="entity-link" :to="{ name: 'stations' }">stations</router-link>.
    </p>

    <quick-search />

    <template v-if="!auth.loaded" />
    <login-prompt v-else-if="!auth.authenticated">
      Log in to keep a list of the factions and systems you follow, with their current state on this page.
    </login-prompt>
    <v-alert v-else-if="auth.isBanned" type="warning" variant="tonal" class="mb-4">
      This account is banned: it can no longer change what it monitors. You can still delete it from your
      <router-link class="entity-link" :to="{ name: 'profile-data' }">profile</router-link>.
    </v-alert>
    <template v-else>
      <section v-if="auth.power" aria-labelledby="home-powerplay" class="mb-6">
        <h2 id="home-powerplay" class="text-headline-small mb-2">PowerPlay: {{ auth.power }}</h2>
        <p class="mb-3">Systems in a Boom, where trade and mining earn the most control points.</p>
        <div class="d-flex flex-wrap ga-3">
          <v-btn
            color="primary"
            variant="flat"
            :prepend-icon="mdiFlagPlusOutline"
            :to="{ name: 'boom-acquisitions', query: { power: auth.power } }"
            >Boom Acquisitions</v-btn
          >
          <v-btn
            color="primary"
            variant="flat"
            :prepend-icon="mdiShieldPlusOutline"
            :to="{ name: 'boom-reinforcements', query: { power: auth.power } }"
            >Boom Reinforcements</v-btn
          >
        </div>
      </section>
      <tick-digest
        v-if="auth.user?.factions?.length || auth.user?.systems?.length || squadron.length"
        :factions="auth.user?.factions ?? []"
        :systems="auth.user?.systems ?? []"
        :squadron="squadron"
      />
      <monitored-list kind="factions" :entities="auth.user?.factions ?? []" />
      <monitored-list kind="systems" :entities="auth.user?.systems ?? []" />
    </template>
  </v-container>
</template>

<script setup lang="ts">
import { mdiFlagPlusOutline, mdiShieldPlusOutline } from '@mdi/js'
import { useHead } from '@unhead/vue'
import { computed, defineAsyncComponent } from 'vue'
import LoginPrompt from '@/components/account/LoginPrompt.vue'
import QuickSearch from '@/components/bgs/QuickSearch.vue'
import { useAuthStore } from '@/stores/auth'

useHead({ title: '' })

// Only logged-in users see the dashboard, so it loads on demand and keeps the home page light
const MonitoredList = defineAsyncComponent(() => import('@/components/account/MonitoredList.vue'))
const TickDigest = defineAsyncComponent(() => import('@/components/account/TickDigest.vue'))
const auth = useAuthStore()

const monitoring = computed(() => auth.authenticated && !auth.isBanned)
// The squadron's factions, each with its role, for the summary's Retreat warnings
const squadron = computed(() => {
  const { primary, supported, enemies } = auth.squadron
  return [
    ...(primary ? [{ ...primary, role: 'primary' as const }] : []),
    ...supported.map((f) => ({ ...f, role: 'supported' as const })),
    ...enemies.map((f) => ({ ...f, role: 'enemy' as const })),
  ]
})
</script>

<style scoped>
.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
</style>
