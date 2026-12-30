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

<template>
  <v-app-bar color="toolbar" density="comfortable" flat border="b" class="app-bar">
    <template #prepend>
      <!-- The logo and, on wide screens, the site's name: one link home. Below 1280px the name
           would push the tools off the bar when the tick is overdue -->
      <v-btn :to="{ name: 'home' }" exact variant="text" height="48" class="home-link px-1" aria-label="Elite BGS home">
        <v-avatar><v-img :src="logo" alt="" /></v-avatar>
        <span v-if="lgAndUp" class="home-title text-uppercase ms-3"
          >Elite <span class="font-weight-light">BGS</span></span
        >
      </v-btn>
    </template>
    <!-- The searches sit by the title; the API, the tick and the account tools on the right -->
    <nav v-if="mdAndUp" aria-label="Main" class="d-flex align-center ms-2">
      <v-btn v-for="link in SEARCH_LINKS" :key="link.name" variant="text" :to="{ name: link.name }">{{
        link.title
      }}</v-btn>
    </nav>
    <v-spacer />
    <!-- Below 1280px the short name (and a short overdue tick) leaves room for the page links -->
    <v-btn v-if="mdAndUp" variant="text" :to="{ name: API_LINK.name }">{{ lgAndUp ? API_LINK.title : 'API' }}</v-btn>

    <template #append>
      <v-btn
        variant="text"
        :color="ticks.overdue ? 'warning' : undefined"
        :to="{ name: 'tick' }"
        :prepend-icon="ticks.overdue ? mdiAlertCircleOutline : smAndUp ? mdiAlarm : undefined"
        :aria-label="tickLabel"
        :title="tickLabel"
      >
        {{ tickTime
        }}<template v-if="ticks.overdue && lgAndUp"> UTC, no tick for {{ ticks.hoursSinceTick }} hours</template
        ><template v-else-if="ticks.overdue && smAndUp">, {{ ticks.hoursSinceTick }} h</template>
      </v-btn>
      <v-btn icon :aria-label="themeLabel" :title="themeLabel" @click="themeStore.toggle()">
        <v-icon :icon="themeStore.name === 'light' ? mdiWeatherNight : mdiWhiteBalanceSunny" />
      </v-btn>
      <template v-if="mdAndUp">
        <v-btn v-if="auth.isAdmin" icon :to="{ name: 'admin-data' }" aria-label="Administration" title="Administration">
          <v-icon :icon="mdiShieldAccount" />
        </v-btn>
        <v-btn icon :to="{ name: 'about' }" exact aria-label="About Elite BGS" title="About Elite BGS">
          <v-icon :icon="mdiInformation" />
        </v-btn>
      </template>

      <v-menu v-if="auth.authenticated">
        <template #activator="{ props: menu }">
          <v-btn v-bind="menu" icon aria-label="Account" title="Account">
            <v-icon :icon="mdiAccount" />
          </v-btn>
        </template>
        <v-list density="compact" role="menu">
          <v-list-item :to="{ name: 'profile-data' }" :prepend-icon="mdiAccount" title="Profile" role="menuitem" />
          <v-list-item :to="{ name: 'squadron' }" :prepend-icon="mdiAccountGroup" title="Squadron" role="menuitem" />
          <v-list-item :prepend-icon="mdiLogout" title="Log out" role="menuitem" @click="logOut" />
        </v-list>
      </v-menu>
      <v-btn v-else icon aria-label="Log in" title="Log in" @click="loginOpen = true">
        <v-icon :icon="mdiAccount" />
      </v-btn>

      <v-menu v-if="!mdAndUp">
        <template #activator="{ props: menu }">
          <v-btn v-bind="menu" icon aria-label="More" title="More">
            <v-icon :icon="mdiDotsVertical" />
          </v-btn>
        </template>
        <v-list density="compact" role="menu">
          <v-list-item
            v-for="link in [...SEARCH_LINKS, API_LINK]"
            :key="link.name"
            :to="{ name: link.name }"
            :title="link.title"
            role="menuitem"
          />
          <v-list-item v-if="auth.isAdmin" :to="{ name: 'admin-data' }" title="Administration" role="menuitem" />
          <v-list-item :to="{ name: 'about' }" title="About" role="menuitem" />
        </v-list>
      </v-menu>
    </template>
  </v-app-bar>
  <login-dialog v-model="loginOpen" />
</template>

<script setup lang="ts">
import {
  mdiAccount,
  mdiAccountGroup,
  mdiAlarm,
  mdiAlertCircleOutline,
  mdiDotsVertical,
  mdiInformation,
  mdiLogout,
  mdiShieldAccount,
  mdiWeatherNight,
  mdiWhiteBalanceSunny,
} from '@mdi/js'
import { computed, ref } from 'vue'
import { useDisplay } from 'vuetify'
import { sitePath } from '@/api/base'
import logo from '@/assets/bgs-logo.svg'
import LoginDialog from '@/components/LoginDialog.vue'
import { useAuthStore } from '@/stores/auth'
import { useThemeStore } from '@/stores/theme'
import { useTicksStore } from '@/stores/ticks'
import { formatUtcDateTime, formatUtcTime } from '@/utils/time'

// The pages anyone can use without logging in: the searches, in the old site's order, markets, and the API
const SEARCH_LINKS = [
  { name: 'systems', title: 'Systems' },
  { name: 'factions', title: 'Factions' },
  { name: 'stations', title: 'Stations' },
  { name: 'markets', title: 'Markets' },
  { name: 'outfitting', title: 'Outfitting' },
] as const
const API_LINK = { name: 'ebgs-api-overview', title: 'Elite BGS API' } as const

const { lgAndUp, mdAndUp, smAndUp } = useDisplay()
const auth = useAuthStore()
const themeStore = useThemeStore()
const ticks = useTicksStore()
const loginOpen = ref(false)

const tickTime = computed(() => (ticks.current ? formatUtcTime(ticks.current.time) : '--:--'))
const tickLabel = computed(() =>
  ticks.current && ticks.overdue
    ? // The visible text (the time, and on wider screens the warning, shortened below lg) is part of the name,
      // for speech control
      smAndUp.value && !lgAndUp.value
      ? `Last tick at ${tickTime.value}, ${String(ticks.hoursSinceTick)} h without a tick (${formatUtcDateTime(ticks.current.time)} UTC)`
      : `Last tick at ${tickTime.value} UTC, no tick for ${String(ticks.hoursSinceTick)} hours (${formatUtcDateTime(ticks.current.time)} UTC)`
    : ticks.current
      ? `Last tick at ${tickTime.value} UTC`
      : ticks.failed
        ? 'Last tick unavailable'
        : 'Loading the last tick',
)
// After logging out, load the home page afresh, so nothing of the account stays on screen
async function logOut() {
  if (await auth.logout()) window.location.assign(sitePath('/'))
}

const themeLabel = computed(() =>
  themeStore.name === 'light' ? 'Switch to the dark theme' : 'Switch to the light theme',
)
</script>

<style scoped>
/* The page you are on is underlined in the site's orange (and is the current link to screen
   readers), instead of the grey fill. The home link is the site's name, not a page tab. */
.app-bar :deep(.v-btn--active:not(.v-btn--icon)) {
  box-shadow: inset 0 -3px 0 rgb(var(--v-theme-primary));
}

.app-bar :deep(.v-btn--active:not(.v-btn--icon) > .v-btn__overlay) {
  opacity: 0;
}

.app-bar :deep(.home-link.v-btn--active) {
  box-shadow: none;
}

.home-title {
  font-size: 1.25rem;
  font-weight: 500;
  letter-spacing: 0.05em;
}
</style>
