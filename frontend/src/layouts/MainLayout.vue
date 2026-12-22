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
  <v-app>
    <a class="skip-link" href="#main" @click.prevent="focusMain">Skip to main content</a>
    <app-bar />
    <v-main id="main" ref="main" tabindex="-1">
      <router-view />
    </v-main>
    <cookie-notice />
    <v-snackbar v-model="clipboard.shown" :timeout="4000">{{ clipboard.message }}</v-snackbar>
  </v-app>
</template>

<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, useTemplateRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import AppBar from '@/components/AppBar.vue'
import CookieNotice from '@/components/CookieNotice.vue'
import { useAuthStore } from '@/stores/auth'
import { useClipboardStore } from '@/stores/clipboard'
import { useGameNamesStore } from '@/stores/gameNames'
import { useTicksStore } from '@/stores/ticks'

const auth = useAuthStore()
const clipboard = useClipboardStore()
const ticks = useTicksStore()
const names = useGameNamesStore()

// The tick is checked again every 10 minutes, so a page left open notices a new tick, or a late one
const TICK_REFRESH_MS = 10 * 60 * 1000
let tickTimer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  void auth.load()
  void ticks.loadCurrent()
  tickTimer = setInterval(() => void ticks.loadCurrent(), TICK_REFRESH_MS)
})
onUnmounted(() => clearInterval(tickTimer))

// After an in-app navigation, move focus to the new page so screen readers announce it and
// keyboard users start from the top of the content (not on the first page load). A link to a
// part of a page (#term) focuses that part instead, when it can take focus (tabindex="-1").
const main = useTemplateRef<{ $el: HTMLElement }>('main')
const route = useRoute()
function focusMain() {
  return main.value?.$el.focus()
}
function focusTarget() {
  const target = route.hash ? document.getElementById(decodeURIComponent(route.hash.slice(1))) : null
  if (target?.getAttribute('tabindex') === '-1') target.focus()
  else focusMain()
}
watch(
  () => route.path,
  () => void nextTick(focusTarget),
)

// The game's display names, for every page. Asked for once; if that fails, again on the next
// page (pages show tidied symbols meanwhile)
watch(
  () => route.path,
  () => void names.load(),
  { immediate: true },
)
</script>
