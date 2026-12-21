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
import { computed, ref, watch } from 'vue'
import type { MonitorKind } from '@/api/auth'
import { api, docsOf, nameSearch } from '@/api/client'
import { useDebounce } from '@/composables/useDebounce'
import { useLatestRequest } from '@/composables/useLatestRequest'
import { useAuthStore } from '@/stores/auth'

interface Option {
  id: string
  name: string
}

const { kind } = defineProps<{ kind: MonitorKind }>()
const auth = useAuthStore()

const noun = computed(() => (kind === 'factions' ? 'faction' : 'system'))
const text = ref('')
const options = ref<Option[]>([])
const chosen = ref<Option | null>(null)
const searching = ref(false)
const busy = ref(false)
const message = ref('')

const noDataText = computed(() =>
  searching.value ? 'Searching…' : text.value.trim() ? `No ${noun.value} matches that` : 'Type to search',
)

async function search(typed: string, signal: AbortSignal): Promise<Option[]> {
  const query = { query: { ...nameSearch(typed), minimal: true, page: 1 } }
  const { data } =
    kind === 'factions'
      ? await api.GET('/ebgs/v6/factions', { params: query, signal })
      : await api.GET('/ebgs/v6/systems', { params: query, signal })
  return docsOf<Option & { _id: string }>(data).map((d) => ({ id: d._id, name: d.name }))
}

// Search once typing pauses. A newer search, or clearing the box, aborts the one in progress,
// so an old answer never shows up later.
const typing = useDebounce(300)
const requests = useLatestRequest()

async function runSearch(q: string) {
  const signal = requests.start()
  searching.value = true
  const found = await search(q, signal).catch(() => [])
  if (signal.aborted) return
  options.value = found
  searching.value = false
}

watch(text, (value) => {
  typing.cancel()
  requests.cancel()
  searching.value = false
  const q = (value ?? '').trim()
  if (!q || q === chosen.value?.name) {
    options.value = []
    return
  }
  typing.run(() => void runSearch(q))
})

async function add(option: Option | null) {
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
  text.value = ''
  options.value = []
}
</script>

<style scoped>
.entity-add {
  min-width: min(100%, 320px);
}
</style>
