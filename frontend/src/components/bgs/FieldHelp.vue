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
<!-- A field's help: an info button beside its label that opens the field's description, with a
     link to the Guide's explanation of the term. A toggletip rather than a tooltip, so it works
     on touch screens and from the keyboard (WCAG 1.4.13): tap, click or Enter opens it, it stays
     open until dismissed, and Escape or a click elsewhere closes it. In a sortable column header
     the button keeps its clicks and Enter to itself, so opening help doesn't sort the table
     (Escape still reaches the menu, which closes on it). -->
<template>
  <v-menu v-model="open" :close-on-content-click="false" location="bottom" max-width="20rem">
    <template #activator="{ props: activator }">
      <v-btn
        v-bind="mergeProps(activator, { 'aria-haspopup': 'dialog' })"
        :aria-label="name"
        :title="name"
        :icon="mdiInformationOutline"
        class="field-help"
        size="small"
        density="comfortable"
        variant="text"
        @click.stop
        @keydown.enter.stop
      />
    </template>
    <v-card :aria-label="field.label" role="dialog">
      <v-card-text class="text-body-medium">
        <p>{{ field.description }}</p>
        <p v-if="field.guide" class="mt-2">
          <router-link :to="{ name: 'guide', hash: `#${field.guide}` }" class="field-help-link" @click="open = false"
            >More about {{ guideTerm }} in the Guide</router-link
          >
        </p>
      </v-card-text>
    </v-card>
  </v-menu>
</template>

<script setup lang="ts">
import { mdiInformationOutline } from '@mdi/js'
import { computed, mergeProps, ref } from 'vue'
import type { Field } from '@/fields'
import { GLOSSARY } from '@/glossary'

const { field } = defineProps<{ field: Field }>()

const open = ref(false)
const name = computed(() => `About ${field.label}`)
const guideTerm = computed(() => (field.guide ? GLOSSARY[field.guide].term.toLowerCase() : ''))
</script>

<style scoped>
.field-help {
  margin-inline-start: 2px;
  vertical-align: middle;
}

.field-help-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
</style>
