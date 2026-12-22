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

<!-- What a detail page shows until its system, faction or station has loaded, or when it
     can't be: every state has a heading, so the page is never without one. -->
<template>
  <div v-if="state !== 'loaded'" role="status">
    <template v-if="state === 'loading'">
      <h1 class="text-headline-large mb-4">Loading the {{ noun }}…</h1>
      <loading-outline shape="detail" />
    </template>
    <template v-else>
      <h1 class="text-headline-large mb-4">
        {{ state === 'not-found' ? `No such ${noun}` : `The ${noun} could not be loaded` }}
      </h1>
      <p class="text-body-large mb-4">
        {{
          state === 'not-found'
            ? `Elite BGS has no ${noun} at this address.`
            : 'Something went wrong. Try again in a little while.'
        }}
      </p>
      <v-btn :to="{ name: back }" variant="tonal">Search {{ back }}</v-btn>
    </template>
  </div>
</template>

<script setup lang="ts">
import LoadingOutline from '@/components/LoadingOutline.vue'
import type { LoadState } from '@/composables/useEntity'

defineProps<{ state: LoadState; noun: string; back: 'systems' | 'factions' | 'stations' }>()
</script>
