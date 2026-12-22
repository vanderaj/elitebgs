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

<!-- A box to choose a faction by name: suggests factions as you type. The model is the
     chosen faction's name, or null -->
<template>
  <v-autocomplete
    v-model="faction"
    v-model:search="text"
    :items="options"
    :label="label"
    :hint="hint"
    :loading="searching"
    :no-data-text="noDataText"
    :prepend-inner-icon="mdiAccountGroup"
    persistent-hint
    clearable
    no-filter
    autocomplete="off"
  />
</template>

<script setup lang="ts">
import { mdiAccountGroup } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { api, docsOf, nameSearch } from '@/api/client'
import { useDebounce } from '@/composables/useDebounce'
import { useLatestRequest } from '@/composables/useLatestRequest'

const { label, hint } = defineProps<{ label: string; hint: string }>()
const faction = defineModel<string | null>({ default: null })

const text = ref('')
const options = ref<string[]>([])
const searching = ref(false)

const noDataText = computed(() =>
  searching.value ? 'Searching…' : text.value.trim() ? 'No faction matches that' : 'Type to search',
)

// Search once typing pauses; a newer search, or clearing the box, aborts the one in progress
const typing = useDebounce(300)
const requests = useLatestRequest()

async function runSearch(q: string) {
  const signal = requests.start()
  searching.value = true
  const { data } = await api
    .GET('/ebgs/v6/factions', { params: { query: { ...nameSearch(q), minimal: true, page: 1 } }, signal })
    .catch(() => ({ data: undefined }))
  if (signal.aborted) return
  options.value = docsOf<{ name: string }>(data).map((f) => f.name)
  searching.value = false
}

watch(text, (value) => {
  typing.cancel()
  requests.cancel()
  searching.value = false
  const q = (value ?? '').trim()
  if (!q || q === faction.value) {
    options.value = []
    return
  }
  typing.run(() => void runSearch(q))
})
</script>
