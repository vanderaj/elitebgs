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
<!-- A data table column header with its field's help: the label, the sort icon when the column
     sorts, and the help button. Used in a table's header.<key> slot, which replaces Vuetify's
     own header content. On narrow screens Vuetify shows rows as cards and renders this slot as
     each cell's title: there it is the label alone, and the table's ColumnsHelp explains the
     columns once instead. -->
<template>
  <span v-if="mobile">{{ field.label }}</span>
  <div v-else class="v-data-table-header__content">
    <!-- The help stays beside the label: Vuetify keeps room for the sort icon even while it is
         hidden, and reverses the order in right-aligned columns -->
    <span class="column-header__label">{{ field.label }}<field-help :field="field" /></span>
    <v-icon v-if="sortIcon" class="v-data-table-header__sort-icon" :icon="sortIcon" />
  </div>
</template>

<script setup lang="ts">
import type { VIcon } from 'vuetify/components'
import FieldHelp from '@/components/bgs/FieldHelp.vue'
import { useTableDisplay } from '@/composables/useTableDisplay'
import type { Field } from '@/fields'

/** sortIcon: Vuetify's sort icon for the column (from the slot's getSortIcon), when it sorts */
const { field, sortIcon = undefined } = defineProps<{ field: Field; sortIcon?: VIcon['$props']['icon'] }>()

const { mobile } = useTableDisplay()
</script>

<style scoped>
.column-header__label {
  display: inline-flex;
  align-items: center;
}
</style>
