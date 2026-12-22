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

<!-- A faction, system or station name with a button that copies it, for pasting into the game
     or other tools. The button shows while the pointer is over the name, while the name (a link)
     or the button has keyboard focus, and always on touch screens. -->
<template>
  <component :is="tag" class="copy-name" :class="{ 'copy-name--block': tag === 'div' }">
    <slot>{{ name }}</slot>
    <v-btn
      class="copy-name__button"
      icon
      size="small"
      variant="text"
      :aria-label="`Copy ${name}`"
      :title="`Copy “${name}”`"
      @click="copy"
    >
      <v-icon :icon="copied ? mdiCheck : mdiContentCopy" size="18" aria-hidden="true" />
    </v-btn>
  </component>
</template>

<script setup lang="ts">
import { mdiCheck, mdiContentCopy } from '@mdi/js'
import { onBeforeUnmount, ref } from 'vue'
import { useClipboardStore } from '@/stores/clipboard'

const { name, tag = 'span' } = defineProps<{ name: string; tag?: 'span' | 'div' }>()
defineSlots<{ default?: () => unknown }>()

const clipboard = useClipboardStore()
// A tick replaces the icon for a moment after copying
const copied = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

async function copy() {
  copied.value = await clipboard.copy(name)
  clearTimeout(timer)
  timer = setTimeout(() => (copied.value = false), 1500)
}

onBeforeUnmount(() => clearTimeout(timer))
</script>

<style scoped>
/* The name and its button side by side: a long name wraps in its own box, beside the button */
.copy-name {
  display: inline-flex;
  align-items: center;
  gap: 0.125rem;
  max-width: 100%;
}
.copy-name--block {
  display: flex;
  gap: 0.25rem;
}
.copy-name__button {
  flex: none;
  width: 1.75rem;
  height: 1.75rem;
  opacity: 0;
}
.copy-name:hover .copy-name__button,
.copy-name:focus-within .copy-name__button {
  opacity: 1;
}
@media (hover: none) {
  .copy-name__button {
    opacity: 1;
  }
}
</style>
