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

<!-- A search box that adds a faction or system to the logged-in user's monitored list -->
<template>
  <div class="d-flex flex-column ga-1 entity-add">
    <v-autocomplete
      v-model="chosen"
      v-model:search="text"
      :items="options"
      :label="`Add a ${noun}`"
      :loading="searching"
      :no-data-text="noDataText"
      :prepend-inner-icon="mdiPlus"
      :disabled="busy"
      item-title="name"
      item-value="id"
      return-object
      no-filter
      hide-details="auto"
      :hint="`Type the start of the ${noun}'s name`"
      density="comfortable"
      @update:model-value="add"
    />
    <span role="status" class="text-body-medium">{{ message }}</span>
  </div>
</template>

<script setup lang="ts">
import { mdiPlus } from '@mdi/js'
import { ref } from 'vue'
import type { MonitorKind } from '@/api/auth'
import { type NameOption, useNameSearch } from '@/composables/useNameSearch'
import { useAuthStore } from '@/stores/auth'

const { kind } = defineProps<{ kind: MonitorKind }>()
const auth = useAuthStore()

const chosen = ref<NameOption | null>(null)
const busy = ref(false)
const message = ref('')
const { noun, text, options, searching, noDataText, clear } = useNameSearch(() => kind, {
  chosen: () => chosen.value?.name,
})

async function add(option: NameOption | null) {
  if (!option) return
  if (auth.isMonitored(kind, option.id)) {
    message.value = `${option.name} is already monitored.`
  } else {
    busy.value = true
    const ok = await auth.setMonitored(kind, option.id, true)
    busy.value = false
    message.value = ok ? `${option.name} is now monitored.` : `Could not monitor ${option.name}. Try again later.`
  }
  chosen.value = null
  clear()
}
</script>

<style scoped>
.entity-add {
  min-width: min(100%, 320px);
}
</style>
