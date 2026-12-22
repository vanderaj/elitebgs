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

<!-- The outline of content still loading: grey shapes where the cards, rows or chart will be.
     Hidden from screen readers, since the text beside it (role="status") says what is loading -->
<template>
  <div aria-hidden="true" class="loading-outline">
    <template v-if="shape === 'detail'">
      <div class="loading-outline__cards mb-6">
        <v-skeleton-loader v-for="n in 8" :key="n" type="list-item-two-line" class="loading-outline__card" />
      </div>
      <v-skeleton-loader type="table-thead, table-row@4" />
    </template>
    <v-row v-else-if="shape === 'cards'" dense>
      <v-col v-for="n in 4" :key="n" cols="12" md="6">
        <v-skeleton-loader type="heading, list-item@2" class="loading-outline__card" />
      </v-col>
    </v-row>
    <v-skeleton-loader v-else-if="shape === 'table'" :type="`table-row@${rows}`" />
    <v-skeleton-loader v-else-if="shape === 'list'" :type="`list-item-two-line@${rows}`" />
    <v-skeleton-loader v-else type="image" class="loading-outline__chart" />
  </div>
</template>

<script setup lang="ts">
const { shape, rows = 5 } = defineProps<{
  shape: 'detail' | 'cards' | 'table' | 'list' | 'chart'
  /** how many rows a table or list outline has */
  rows?: number
}>()
</script>

<style scoped>
/* The same grid as DetailList's summary cards */
.loading-outline__cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(15rem, calc(50% - 6px)), 1fr));
  gap: 12px;
}

.loading-outline__card {
  border-radius: 8px;
  background: rgba(var(--v-theme-on-surface), 0.05);
}

.loading-outline__chart :deep(.v-skeleton-loader__image) {
  height: 20rem;
}
</style>
