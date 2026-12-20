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

<!-- The home page: an introduction, and for a logged-in user the factions and systems they
     monitor -->
<template>
  <v-container :class="{ 'page-wide': monitoring }">
    <h1 class="text-headline-large mb-4">Elite BGS</h1>
    <p class="text-body-large mb-6">
      Elite BGS tracks the Elite Dangerous background simulation: factions, systems and stations, and their history.
      Search the <router-link class="entity-link" :to="{ name: 'systems' }">systems</router-link>,
      <router-link class="entity-link" :to="{ name: 'factions' }">factions</router-link> or
      <router-link class="entity-link" :to="{ name: 'stations' }">stations</router-link>.
    </p>

    <template v-if="!auth.loaded" />
    <login-prompt v-else-if="!auth.authenticated">
      Log in to keep a list of the factions and systems you follow, with their current state on this page.
    </login-prompt>
    <v-alert v-else-if="auth.isBanned" type="warning" variant="tonal" class="mb-4">
      This account is banned: it can no longer change what it monitors. You can still delete it from your
      <router-link class="entity-link" :to="{ name: 'profile-data' }">profile</router-link>.
    </v-alert>
    <template v-else>
      <monitored-list kind="factions" :entities="auth.user?.factions ?? []" />
      <monitored-list kind="systems" :entities="auth.user?.systems ?? []" />
    </template>
  </v-container>
</template>

<script setup lang="ts">
import { useHead } from '@unhead/vue'
import { computed, defineAsyncComponent, onMounted } from 'vue'
import LoginPrompt from '@/components/account/LoginPrompt.vue'
import { useAuthStore } from '@/stores/auth'
import { useGameNamesStore } from '@/stores/gameNames'

useHead({ title: '' })

// Only logged-in users see the dashboard, so it loads on demand and keeps the home page light
const MonitoredList = defineAsyncComponent(() => import('@/components/account/MonitoredList.vue'))
const auth = useAuthStore()
const names = useGameNamesStore()
onMounted(() => void names.load())

const monitoring = computed(() => auth.authenticated && !auth.isBanned)
</script>

<style scoped>
.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
</style>
