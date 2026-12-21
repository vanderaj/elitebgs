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

<!-- "Elsewhere": the same system or station on other community sites, opened in a new tab. -->
<template>
  <p v-if="links.length" class="mt-4">
    <span class="text-medium-emphasis me-1">Elsewhere:</span>
    <template v-for="(link, i) in links" :key="link.site">
      <template v-if="i > 0">, </template>
      <a class="external-link" :href="link.href" target="_blank" rel="noopener noreferrer"
        >{{ name }} on {{ link.site }}<span class="d-sr-only"> (opens in a new tab)</span></a
      >
    </template>
  </p>
</template>

<script setup lang="ts">
import type { ExternalLink } from '@/utils/external'

defineProps<{ links: ExternalLink[]; name: string }>()
</script>

<style scoped>
.external-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
</style>
