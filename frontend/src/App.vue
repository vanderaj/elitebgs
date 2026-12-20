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
  <router-view />
</template>

<script setup lang="ts">
import { useHead } from '@unhead/vue'
import { watch } from 'vue'
import { useTheme } from 'vuetify'
import { useThemeStore } from '@/stores/theme'

useHead({ titleTemplate: (title) => (title ? `${title} | Elite BGS` : 'Elite BGS') })

// The store holds the choice (and remembers it); Vuetify applies it
const themeStore = useThemeStore()
const theme = useTheme()
watch(
  () => themeStore.name,
  (name) => theme.change(name),
  { immediate: true },
)
</script>
