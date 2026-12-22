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

<!-- The facts about a system, faction or station, as a description list drawn as a grid of cards,
     each with its field's icon. Each label has its field's help, and a value with a route is a
     link. Ends with when the data was last updated. A card can have a tooltip (the State card says
     how to extend or end its state). -->
<template>
  <dl class="detail-list">
    <div v-for="item in items" :key="item.field.label" class="detail-card" :title="item.hint">
      <v-icon v-if="fieldIcon(item.field)" :icon="fieldIcon(item.field)" class="detail-icon" aria-hidden="true" />
      <dt>{{ item.field.label }}<field-help :field="item.field" /></dt>
      <dd>
        <copy-name v-if="item.to && item.value && item.copy" :name="item.value"
          ><router-link :to="item.to">{{ item.value }}</router-link></copy-name
        >
        <router-link v-else-if="item.to && item.value" :to="item.to">{{ item.value }}</router-link>
        <template v-else>{{ item.value || '—' }}</template>
        <span v-if="item.note" class="detail-note">{{ item.note }}</span>
      </dd>
    </div>
    <div v-if="updated" class="detail-card">
      <v-icon :icon="fieldIcon(FIELDS.updated)" class="detail-icon" aria-hidden="true" />
      <dt>{{ FIELDS.updated.label }}<field-help :field="FIELDS.updated" /></dt>
      <dd><updated-at :time="updated" /></dd>
    </div>
  </dl>
</template>

<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'
import FieldHelp from '@/components/bgs/FieldHelp.vue'
import UpdatedAt from '@/components/bgs/UpdatedAt.vue'
import CopyName from '@/components/bgs/CopyName.vue'
import { type Field, FIELDS, fieldIcon } from '@/fields'

export interface DetailItem {
  field: Field
  value: string | undefined
  to?: RouteLocationRaw
  /** A tooltip for the card, such as how to extend or end the state shown */
  hint?: string | undefined
  /** Smaller text under the value, a line per line */
  note?: string | undefined
  /** The value is a faction, system or station name: offer to copy it */
  copy?: boolean
}

defineProps<{ items: DetailItem[]; updated?: string }>()
</script>

<style scoped>
.detail-list {
  display: grid;
  /* Two to a row on a phone, as many as fit on wider screens */
  grid-template-columns: repeat(auto-fill, minmax(min(15rem, calc(50% - 6px)), 1fr));
  gap: 12px;
  margin: 0;
}

/* A card per fact: icon on the left, label above value on the right */
.detail-card {
  display: grid;
  grid-template-columns: auto 1fr;
  grid-template-rows: auto auto;
  column-gap: 12px;
  align-items: center;
  /* Label and value stay together in the middle of a card that its row makes taller */
  align-content: center;
  padding: 12px 16px;
  border-radius: 8px;
  background: rgba(var(--v-theme-on-surface), 0.05);
}

.detail-icon {
  grid-row: 1 / span 2;
  color: rgb(var(--v-theme-primary));
}

/* On a phone the text needs the room more than the icon does */
@media (max-width: 30rem) {
  .detail-card {
    grid-template-columns: 1fr;
  }

  .detail-icon {
    display: none;
  }
}

.detail-list :deep(dt) {
  font-size: 0.875rem;
  font-weight: 500;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}

.detail-list :deep(dd) {
  margin: 0;
  font-size: 1.0625rem;
  font-weight: 500;
  overflow-wrap: anywhere;
}

.detail-note {
  display: block;
  margin-top: 2px;
  font-size: 0.8125rem;
  font-weight: 400;
  white-space: pre-line;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}

.detail-list :deep(.v-chip) {
  /* A long chip (how long ago) wraps inside its card */
  max-width: 100%;
  height: auto;
  min-height: 24px;
  padding-block: 2px;
  white-space: normal;
}

.detail-list :deep(a) {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
</style>
