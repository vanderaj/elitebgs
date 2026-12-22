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

<!-- On the factions and systems search pages: links to what the logged-in user monitors, so they
     needn't search for them -->
<template>
  <nav v-if="entities.length" :aria-label="`Your ${kind}`" class="mb-4">
    <span class="text-body-large me-2">You monitor:</span>
    <ul class="monitored-links">
      <li v-for="entity in entities" :key="entity.id">
        <copy-name :name="entity.name"
          ><router-link class="entity-link" :to="routeOf(entity.id)">{{ entity.name }}</router-link></copy-name
        >
      </li>
    </ul>
  </nav>
</template>

<script setup lang="ts">
import CopyName from '@/components/bgs/CopyName.vue'
import { computed } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import type { MonitorKind } from '@/api/auth'
import { useAuthStore } from '@/stores/auth'

const { kind } = defineProps<{ kind: MonitorKind }>()

const auth = useAuthStore()

const entities = computed(() =>
  auth.authenticated ? [...(auth.user?.[kind] ?? [])].sort((a, b) => a.name.localeCompare(b.name)) : [],
)

function routeOf(id: string): RouteLocationRaw {
  return kind === 'factions'
    ? { name: 'faction-detail', params: { factionId: id } }
    : { name: 'system-detail', params: { systemId: id } }
}
</script>

<style scoped>
.monitored-links {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
</style>
