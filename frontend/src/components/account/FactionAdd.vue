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

<!-- A search box that picks one faction by name, for the squadron lists -->
<template>
  <v-autocomplete
    v-model="chosen"
    v-model:search="text"
    class="faction-add"
    :items="options"
    :label="label"
    :loading="searching"
    :no-data-text="noDataText"
    :prepend-inner-icon="mdiPlus"
    :disabled="disabled"
    item-title="name"
    item-value="id"
    return-object
    no-filter
    hide-details="auto"
    hint="Type the start of the faction's name"
    density="comfortable"
    @update:model-value="pick"
  />
</template>

<script setup lang="ts">
import { mdiPlus } from '@mdi/js'
import { ref } from 'vue'
import { type NameOption, useNameSearch } from '@/composables/useNameSearch'

const { label, disabled = false } = defineProps<{ label: string; disabled?: boolean }>()
const emit = defineEmits<{ pick: [option: NameOption] }>()

const chosen = ref<NameOption | null>(null)
const { text, options, searching, noDataText, clear } = useNameSearch('factions', {
  chosen: () => chosen.value?.name,
})

function pick(option: NameOption | null) {
  if (!option) return
  emit('pick', option)
  chosen.value = null
  clear()
}
</script>

<style scoped>
.faction-add {
  max-width: 560px;
}
</style>
