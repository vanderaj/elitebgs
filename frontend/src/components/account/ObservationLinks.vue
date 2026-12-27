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

<!-- "Alpha Union in Sol": a faction and a system, each a link to its page -->
<template>
  <copy-name :name="observation.faction"
    ><router-link class="entity-link" :to="{ name: 'faction-detail', params: { factionId: observation.factionId } }">{{
      observation.faction
    }}</router-link></copy-name
  >
  in
  <copy-name :name="observation.system"
    ><router-link class="entity-link" :to="{ name: 'system-detail', params: { systemId: observation.systemId } }">{{
      observation.system
    }}</router-link></copy-name
  >
</template>

<script setup lang="ts">
import CopyName from '@/components/bgs/CopyName.vue'
import type { Observation } from '@/utils/digest'

defineProps<{ observation: Pick<Observation, 'factionId' | 'faction' | 'systemId' | 'system'> }>()
</script>

<style scoped>
.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
</style>
