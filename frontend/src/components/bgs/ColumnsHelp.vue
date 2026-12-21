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
<!-- What a table's columns mean, for narrow screens: the table then shows rows as cards with no
     header row to hold each column's help, so one button above it opens every column's
     description (a toggletip, like FieldHelp). Shows nothing on wider screens. -->
<template>
  <v-menu v-if="mobile" v-model="open" :close-on-content-click="false" location="bottom" max-width="22rem">
    <template #activator="{ props: activator }">
      <v-btn
        v-bind="mergeProps(activator, { 'aria-haspopup': 'dialog' })"
        :prepend-icon="mdiInformationOutline"
        class="mb-2"
        size="small"
        variant="text"
        >About these columns</v-btn
      >
    </template>
    <v-card aria-label="About these columns" role="dialog">
      <v-card-text class="text-body-medium">
        <dl class="columns-help">
          <div v-for="field in fields" :key="field.label">
            <dt>{{ field.label }}</dt>
            <dd>
              {{ field.description }}
              <router-link
                v-if="field.guide"
                :to="{ name: 'guide', hash: `#${field.guide}` }"
                class="columns-help-link"
                @click="open = false"
                >More about {{ GLOSSARY[field.guide].term.toLowerCase() }}</router-link
              >
            </dd>
          </div>
        </dl>
      </v-card-text>
    </v-card>
  </v-menu>
</template>

<script setup lang="ts">
import { mdiInformationOutline } from '@mdi/js'
import { mergeProps, ref } from 'vue'
import { useTableDisplay } from '@/composables/useTableDisplay'
import type { Field } from '@/fields'
import { GLOSSARY } from '@/glossary'

const { fields } = defineProps<{ fields: readonly Field[] }>()

const open = ref(false)
const { mobile } = useTableDisplay()
</script>

<style scoped>
.columns-help {
  display: grid;
  gap: 8px;
  margin: 0;
}

.columns-help dt {
  font-weight: 500;
}

.columns-help dd {
  margin: 0;
}

.columns-help-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
</style>
