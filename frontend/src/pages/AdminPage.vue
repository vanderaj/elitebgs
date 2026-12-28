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

<!-- Administration: find users, change their access, delete accounts, check and revert the
     installation owners commanders set, and see the services' health. The server checks
     administrator access on every request; this page only hides what can't be used. -->
<template>
  <v-container>
    <h1 class="text-headline-large mb-4">Administration</h1>

    <template v-if="!auth.loaded" />
    <login-prompt v-else-if="!auth.authenticated">Log in as an administrator to manage Elite BGS.</login-prompt>
    <p v-else-if="!auth.isAdmin" class="text-body-large">This page needs administrator access.</p>
    <template v-else>
      <v-tabs v-model="tab" class="mb-6" color="primary">
        <v-tab value="users">Users</v-tab>
        <v-tab value="owners">Owner changes</v-tab>
        <v-tab value="health">Health</v-tab>
      </v-tabs>
      <services-health v-if="tab === 'health'" />
      <owner-changes v-if="tab === 'owners'" />
    </template>
    <template v-if="auth.isAdmin && tab === 'users'">
      <v-row>
        <v-col cols="12" sm="8" md="6">
          <v-text-field
            v-model="text"
            type="search"
            label="User name or Discord ID"
            :prepend-inner-icon="mdiMagnify"
            hint="Matches the start of the user name or the Discord ID"
            persistent-hint
            clearable
          />
        </v-col>
      </v-row>
      <p role="status" class="text-body-medium mb-2">{{ summary }}</p>
      <columns-help :fields="FIELD_HEADERS.map((h) => h.field)" />
      <v-data-table-server
        mobile-breakpoint="sm"
        :headers="HEADERS"
        :items="users"
        :items-length="total"
        :page="page"
        :items-per-page="limit"
        :items-per-page-options="pageSizeOptions(total)"
        :loading="loading"
        :no-data-text="loading ? 'Loading…' : 'No users'"
        item-value="_id"
        @update:page="setPage"
        @update:items-per-page="setLimit"
      >
        <template #loading><loading-outline shape="table" /></template>
        <template v-for="h in FIELD_HEADERS" :key="h.key" #[`header.${h.key}`]="{ column, getSortIcon }">
          <column-header :field="h.field" :sort-icon="column.sortable ? getSortIcon(column) : undefined" />
        </template>
        <template #[`item.access`]="{ item }">
          <v-select
            :model-value="item.access"
            :items="ACCESS_OPTIONS"
            :aria-label="`Access for ${item.username}`"
            :disabled="isSelf(item) || busy === item._id"
            density="compact"
            hide-details
            class="access"
            @update:model-value="(value: Access) => changeAccess(item, value)"
          />
        </template>
        <template #[`item.monitoring`]="{ item }">
          {{ countOf(item.factions?.length ?? 0, 'faction') }}, {{ countOf(item.systems?.length ?? 0, 'system') }}
        </template>
        <template #[`item.actions`]="{ item }">
          <v-btn
            variant="text"
            color="error"
            :icon="mdiAccountRemove"
            :aria-label="`Delete ${item.username}`"
            :title="isSelf(item) ? 'Delete your own account from your profile' : `Delete ${item.username}`"
            :disabled="isSelf(item)"
            @click="toDelete = item"
          />
        </template>
      </v-data-table-server>
      <p role="status" class="text-body-medium mt-2">{{ message }}</p>
    </template>

    <v-dialog :model-value="toDelete !== null" max-width="440" @update:model-value="toDelete = null">
      <v-card :title="`Delete ${toDelete?.username}?`">
        <v-card-text>
          Their account and everything they monitor are deleted, and they are logged out everywhere. This can't be
          undone.
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn @click="toDelete = null">Cancel</v-btn>
          <v-btn color="error" variant="flat" :loading="busy === toDelete?._id" @click="confirmDelete">
            Delete account
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-container>
</template>

<script setup lang="ts">
import { mdiAccountRemove, mdiMagnify } from '@mdi/js'
import { useHead } from '@unhead/vue'
import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { type AdminUser, fetchUsers, setAccess } from '@/api/admin'
import { type Access, deleteAccount } from '@/api/auth'
import LoadingOutline from '@/components/LoadingOutline.vue'
import LoginPrompt from '@/components/account/LoginPrompt.vue'
import OwnerChanges from '@/components/admin/OwnerChanges.vue'
import ServicesHealth from '@/components/admin/ServicesHealth.vue'
import ColumnHeader from '@/components/bgs/ColumnHeader.vue'
import ColumnsHelp from '@/components/bgs/ColumnsHelp.vue'
import { useDebounce } from '@/composables/useDebounce'
import { useLatestRequest } from '@/composables/useLatestRequest'
import { PAGE_SIZES, type PageSize, pageSizeOptions, toPageSize } from '@/composables/usePagedList'
import { ACCESS_NAMES, FIELDS } from '@/fields'
import { useAuthStore } from '@/stores/auth'
import { countOf, formatCount } from '@/utils/bgs'

useHead({ title: 'Administration' })
const auth = useAuthStore()
const route = useRoute()
const router = useRouter()

// The tab is in the URL, so a refresh or a shared link opens the same one
const TABS = ['users', 'owners', 'health'] as const
const tab = computed({
  get: () => TABS.find((t) => t === route.query.tab) ?? 'users',
  set: (value: string) => {
    const next = TABS.find((t) => t === value)
    void router.replace({ query: { ...route.query, tab: next && next !== 'users' ? next : undefined } })
  },
})

// The columns that show a field, with its help (Monitoring and Delete are the admin's tools)
const FIELD_HEADERS = [
  { title: FIELDS.username.label, field: FIELDS.username, key: 'username', sortable: false },
  { title: FIELDS.discordId.label, field: FIELDS.discordId, key: 'id', sortable: false },
  { title: FIELDS.access.label, field: FIELDS.access, key: 'access', sortable: false },
]
const HEADERS = [
  ...FIELD_HEADERS,
  { title: 'Monitoring', key: 'monitoring', sortable: false },
  { title: 'Delete', key: 'actions', sortable: false, align: 'end' as const },
]
const ACCESS_OPTIONS = (Object.keys(ACCESS_NAMES) as Access[]).map((value) => ({
  value,
  title: ACCESS_NAMES[value],
}))

function isSelf(user: AdminUser) {
  return user._id === auth.user?._id
}

const text = ref('')
const query = ref('')
const page = ref(1)
const limit = ref<PageSize>(PAGE_SIZES[0])
const users = shallowRef<AdminUser[]>([])
const total = ref(0)
const loading = ref(false)
const failed = ref(false)
const message = ref('')
const busy = ref<string | null>(null)
const toDelete = ref<AdminUser | null>(null)

const requests = useLatestRequest()
async function load() {
  if (!auth.isAdmin) return
  const signal = requests.start()
  loading.value = true
  try {
    const result = await fetchUsers({ page: page.value, limit: limit.value, beginsWith: query.value, signal })
    if (signal.aborted) return
    users.value = result.docs
    total.value = result.total
    failed.value = false
  } catch {
    if (!signal.aborted) failed.value = true
  } finally {
    if (!signal.aborted) loading.value = false
  }
}

// A new search starts at page 1, once typing pauses
const typing = useDebounce(300)
watch(text, (value) => {
  typing.run(() => {
    query.value = (value ?? '').trim()
    page.value = 1
    void load()
  })
})
watch(() => auth.isAdmin, load, { immediate: true })

function setPage(value: number) {
  page.value = value
  void load()
}

// Another page size starts again at the first page
function setLimit(value: number) {
  const size = toPageSize(value)
  if (size === limit.value) return
  limit.value = size
  page.value = 1
  void load()
}

const summary = computed(() => {
  if (failed.value) return 'Could not load the users. Try again later.'
  if (loading.value) return 'Loading…'
  return `${formatCount(total.value)} ${total.value === 1 ? 'user' : 'users'}${query.value ? ` starting with “${query.value}”` : ''}.`
})

async function changeAccess(user: AdminUser, access: Access) {
  busy.value = user._id
  const ok = await setAccess(user, access).catch(() => false)
  busy.value = null
  message.value = ok
    ? `${user.username} now has ${ACCESS_NAMES[access].toLowerCase()} access.`
    : `Could not change ${user.username}'s access. Try again later.`
  await load()
}

async function confirmDelete() {
  const user = toDelete.value
  if (!user) return
  busy.value = user._id
  const ok = await deleteAccount(user._id).catch(() => false)
  busy.value = null
  toDelete.value = null
  message.value = ok
    ? `${user.username}'s account has been deleted.`
    : `Could not delete ${user.username}. Try again later.`
  await load()
}
</script>

<style scoped>
.access {
  min-width: 11rem;
}
</style>
