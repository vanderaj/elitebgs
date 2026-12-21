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
  <v-app-bar color="toolbar" density="comfortable">
    <template #prepend>
      <v-btn :to="{ name: 'home' }" exact icon aria-label="Elite BGS home">
        <v-avatar><v-img :src="logo" alt="" /></v-avatar>
      </v-btn>
    </template>
    <v-app-bar-title class="text-uppercase">Elite <span class="font-weight-light">BGS</span></v-app-bar-title>

    <template v-if="mdAndUp">
      <v-btn variant="text" :to="{ name: 'ebgs-api-overview' }">Elite BGS API</v-btn>
    </template>

    <template #append>
      <v-btn
        variant="text"
        :to="{ name: 'tick' }"
        :prepend-icon="ticks.overdue ? mdiAlertCircleOutline : smAndUp ? mdiAlarm : undefined"
        :aria-label="tickLabel"
        :title="tickLabel"
      >
        {{ tickTime
        }}<template v-if="ticks.overdue && smAndUp"> UTC, no tick for {{ ticks.hoursSinceTick }} hours</template>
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
          <v-list-item :href="logoutUrl" :prepend-icon="mdiLogout" title="Log out" role="menuitem" />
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
          <v-list-item :to="{ name: 'ebgs-api-overview' }" title="Elite BGS API" role="menuitem" />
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
import { logoutUrl } from '@/api/auth'
import logo from '@/assets/bgs-logo.svg'
import LoginDialog from '@/components/LoginDialog.vue'
import { useAuthStore } from '@/stores/auth'
import { useThemeStore } from '@/stores/theme'
import { useTicksStore } from '@/stores/ticks'
import { formatUtcDateTime, formatUtcTime } from '@/utils/time'

const { mdAndUp, smAndUp } = useDisplay()
const auth = useAuthStore()
const themeStore = useThemeStore()
const ticks = useTicksStore()
const loginOpen = ref(false)

const tickTime = computed(() => (ticks.current ? formatUtcTime(ticks.current.time) : '--:--'))
const tickLabel = computed(() =>
  ticks.current && ticks.overdue
    ? // The visible text (the time, and on wider screens the warning) is part of the name, for speech control
      `Last tick at ${tickTime.value} UTC, no tick for ${String(ticks.hoursSinceTick)} hours (${formatUtcDateTime(ticks.current.time)} UTC)`
    : ticks.current
      ? `Last tick at ${tickTime.value} UTC`
      : ticks.failed
        ? 'Last tick unavailable'
        : 'Loading the last tick',
)
const themeLabel = computed(() =>
  themeStore.name === 'light' ? 'Switch to the dark theme' : 'Switch to the light theme',
)
</script>
