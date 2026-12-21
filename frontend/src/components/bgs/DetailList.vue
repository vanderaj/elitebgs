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

<!-- The facts about a system, faction or station, as a description list. Each label has its
     field's help, and a value with a route is a link. Ends with when the data was last updated. -->
<template>
  <dl class="detail-list">
    <div v-for="item in items" :key="item.field.label">
      <dt>{{ item.field.label }}<field-help :field="item.field" /></dt>
      <dd>
        <router-link v-if="item.to && item.value" :to="item.to">{{ item.value }}</router-link>
        <template v-else>{{ item.value || '—' }}</template>
      </dd>
    </div>
    <div v-if="updated">
      <dt>{{ FIELDS.updated.label }}<field-help :field="FIELDS.updated" /></dt>
      <dd><updated-at :time="updated" /></dd>
    </div>
  </dl>
</template>

<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'
import FieldHelp from '@/components/bgs/FieldHelp.vue'
import UpdatedAt from '@/components/bgs/UpdatedAt.vue'
import { type Field, FIELDS } from '@/fields'

export interface DetailItem {
  field: Field
  value: string | undefined
  to?: RouteLocationRaw
}

defineProps<{ items: DetailItem[]; updated?: string }>()
</script>

<style scoped>
.detail-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
  gap: 16px 24px;
  margin: 0;
}

.detail-list :deep(dt) {
  font-weight: 500;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}

.detail-list :deep(dd) {
  margin: 0;
  overflow-wrap: anywhere;
}

.detail-list :deep(a) {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
</style>
