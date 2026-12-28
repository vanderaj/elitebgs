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

<!-- The admin page's Owner changes tab: each installation owner a commander has set, newest
     first, with who set it and what it replaced. A change the installation still has can be
     reverted, which puts back exactly what it replaced. -->
<template>
  <section aria-labelledby="owner-changes">
    <h2 id="owner-changes" class="text-headline-small mb-2">Installation owner changes</h2>
    <p class="text-body-medium mb-2">
      Owners set by logged-in commanders. Revert one that is wrong: the installation gets back the owner it replaced. A
      change that a newer report has replaced can't be reverted.
    </p>
    <p role="status" class="text-body-large mb-2">{{ summary }}</p>
    <v-data-table-server
      mobile-breakpoint="sm"
      :headers="HEADERS"
      :items="changes"
      :items-length="total"
      :page="page"
      :items-per-page="limit"
      :items-per-page-options="pageSizeOptions(total)"
      :loading="loading"
      :no-data-text="loading ? 'Loading…' : 'No changes'"
      item-value="_id"
      aria-label="Installation owner changes"
      @update:page="setPage"
      @update:items-per-page="setLimit"
    >
      <template #loading><loading-outline shape="table" /></template>
      <template #[`item.changed_at`]="{ item }">{{ formatUtcDateTime(item.changed_at) }} UTC</template>
      <template #[`item.installation`]="{ item }">
        {{ item.installation }},
        <router-link class="entity-link" :to="{ name: 'system-detail', params: { systemId: item.system_id } }">{{
          item.system
        }}</router-link>
      </template>
      <template #[`item.previous_faction`]="{ item }">{{ item.previous_faction ?? 'Unknown' }}</template>
      <template #[`item.username`]="{ item }">{{ item.username ?? 'Deleted account' }}</template>
      <template #[`item.status`]="{ item }">
        <template v-if="item.reverted_at"
          >Reverted {{ formatUtcDateTime(item.reverted_at) }} UTC<template v-if="item.reverted_by_username">
            by {{ item.reverted_by_username }}</template
          ></template
        >
        <v-btn
          v-else-if="item.current"
          variant="tonal"
          size="small"
          :loading="busy === item._id"
          :aria-label="`Revert ${item.installation}'s owner to ${item.previous_faction ?? 'unknown'}`"
          @click="revert(item)"
          >Revert</v-btn
        >
        <template v-else>Replaced by a newer report</template>
      </template>
    </v-data-table-server>
    <v-snackbar v-model="showMessage" :timeout="8000">{{ message }}</v-snackbar>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { fetchOwnerChanges, type OwnerChange, revertOwnerChange } from '@/api/admin'
import LoadingOutline from '@/components/LoadingOutline.vue'
import { useLatestRequest } from '@/composables/useLatestRequest'
import { PAGE_SIZES, type PageSize, pageSizeOptions, toPageSize } from '@/composables/usePagedList'
import { formatCount } from '@/utils/bgs'
import { formatUtcDateTime } from '@/utils/time'

const HEADERS = [
  { title: 'When', key: 'changed_at', sortable: false },
  { title: 'Installation', key: 'installation', sortable: false },
  { title: 'New owner', key: 'faction', sortable: false },
  { title: 'Replaced', key: 'previous_faction', sortable: false },
  { title: 'Set by', key: 'username', sortable: false },
  { title: 'Status', key: 'status', sortable: false },
]

const page = ref(1)
const limit = ref<PageSize>(PAGE_SIZES[0])
const changes = shallowRef<OwnerChange[]>([])
const total = ref(0)
const loading = ref(false)
const failed = ref(false)
const busy = ref<string | null>(null)
const message = ref('')
const showMessage = ref(false)

const requests = useLatestRequest()
async function load() {
  const signal = requests.start()
  loading.value = true
  try {
    const result = await fetchOwnerChanges({ page: page.value, limit: limit.value, signal })
    if (signal.aborted) return
    changes.value = result.docs
    total.value = result.total
    failed.value = false
  } catch {
    if (!signal.aborted) failed.value = true
  } finally {
    if (!signal.aborted) loading.value = false
  }
}
onMounted(load)

function setPage(value: number) {
  page.value = value
  void load()
}

function setLimit(value: number) {
  const size = toPageSize(value)
  if (size === limit.value) return
  limit.value = size
  page.value = 1
  void load()
}

async function revert(change: OwnerChange) {
  busy.value = change._id
  const result = await revertOwnerChange(change._id).catch(() => ({
    ok: false as const,
    message: 'The change could not be reverted.',
  }))
  busy.value = null
  message.value = result.ok
    ? `${change.installation}'s owner is ${change.previous_faction ?? 'unknown'} again.`
    : result.message
  showMessage.value = true
  await load()
}

const summary = computed(() => {
  if (failed.value) return 'Could not load the changes. Try again later.'
  if (loading.value) return 'Loading…'
  return `${formatCount(total.value)} ${total.value === 1 ? 'change' : 'changes'}.`
})
</script>

<style scoped>
.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
</style>
