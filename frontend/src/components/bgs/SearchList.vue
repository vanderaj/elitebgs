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

<!-- The search page for systems, factions or stations: a name search and a page of results
     from the server. The search, the page, its size and any of the page's own filters live in
     the URL (?q=&page=&limit=&faction=), so links, reloads and the back button keep them. -->
<template>
  <v-container>
    <h1 class="text-headline-large mb-4">{{ title }}</h1>
    <!-- Above the search: the page's own extras, such as what the user monitors -->
    <slot />
    <v-row>
      <v-col cols="12" sm="8" md="6">
        <v-text-field
          v-model="text"
          type="search"
          :label="searchLabel"
          :hint="`Matches the start of the name, or anywhere in it from 3 characters, for example ${example}`"
          persistent-hint
          clearable
          autocomplete="off"
          spellcheck="false"
          :prepend-inner-icon="mdiMagnify"
          @update:model-value="onInput"
        />
      </v-col>
      <!-- The page's own filters, beside the search -->
      <v-col v-if="$slots.filters" cols="12" sm="8" md="6">
        <slot name="filters" />
      </v-col>
    </v-row>
    <p class="text-body-medium my-2" role="status">{{ status }}</p>
    <columns-help :fields="headers.map((h) => h.field)" />
    <v-data-table-server
      mobile-breakpoint="sm"
      :headers="headers"
      :items="rows"
      :items-length="total"
      :page="page"
      :items-per-page="limit"
      :items-per-page-options="pageSizeOptions(total)"
      :loading="loading"
      :no-data-text="loading ? 'Loading…' : 'No results'"
      density="comfortable"
      item-value="id"
      @update:page="setPage"
      @update:items-per-page="setLimit"
    >
      <template #loading><loading-outline shape="table" /></template>
      <template v-for="h in headers" :key="h.key" #[`header.${h.key}`]="{ column, getSortIcon }">
        <column-header :field="h.field" :sort-icon="column.sortable ? getSortIcon(column) : undefined" />
      </template>
      <template #[`item.name`]="{ item }">
        <copy-name :name="item.name"
          ><router-link class="entity-link" :to="itemRoute(item.id)">{{ item.name }}</router-link></copy-name
        >
      </template>
    </v-data-table-server>
  </v-container>
</template>

<script setup lang="ts" generic="T">
import { mdiMagnify } from '@mdi/js'
import { computed, ref, shallowRef, watch } from 'vue'
import { type RouteLocationRaw, useRoute, useRouter } from 'vue-router'
import LoadingOutline from '@/components/LoadingOutline.vue'
import ColumnHeader from '@/components/bgs/ColumnHeader.vue'
import ColumnsHelp from '@/components/bgs/ColumnsHelp.vue'
import CopyName from '@/components/bgs/CopyName.vue'
import { useDebounce } from '@/composables/useDebounce'
import { useLatestRequest } from '@/composables/useLatestRequest'
import { PAGE_SIZES, type PageSize, pageSizeOptions, toPageSize } from '@/composables/usePagedList'
import type { Field } from '@/fields'

/** One search: a page of names matching `text`; abort it when `signal` says so */
export interface SearchRequest {
  page: number
  /** results per page, for the API's `limit` */
  limit: PageSize
  text: string
  /** the page's own filters from the URL (`filters` prop), when set */
  filters: Record<string, string>
  signal: AbortSignal
}

export interface SearchRow {
  id: string
  name: string
  [column: string]: string
}

const {
  title,
  searchLabel,
  example,
  noun,
  headers,
  search,
  toRow,
  itemRoute,
  filters = [],
  filterText = '',
} = defineProps<{
  title: string
  searchLabel: string
  example: string
  noun: string
  headers: Array<{ title: string; field: Field; key: string; sortable?: boolean }>
  search: (request: SearchRequest) => Promise<{ docs: T[]; total: number } | null>
  toRow: (item: T) => SearchRow
  itemRoute: (id: string) => RouteLocationRaw
  /** URL query keys of the page's own filters, besides q, page and limit: a change searches again */
  filters?: string[]
  /** the filters in words for the status, such as " owned by Alpha Union" */
  filterText?: string
}>()
defineSlots<{ default?: () => unknown; filters?: () => unknown }>()

const route = useRoute()
const router = useRouter()

const query = computed(() => (typeof route.query.q === 'string' ? route.query.q : ''))
const page = computed(() => Math.max(1, Number(route.query.page) || 1))
const limit = computed(() => toPageSize(Number(route.query.limit)))
const filterValues = computed(() =>
  Object.fromEntries(
    filters.flatMap((key) => {
      const value = route.query[key]
      return typeof value === 'string' && value ? [[key, value]] : []
    }),
  ),
)
// Compared as text, so a new object with the same filters doesn't search again
const filterKey = computed(() => JSON.stringify(filterValues.value))

const items = shallowRef<T[]>([])
const total = ref(0)
const loading = ref(false)
const failed = ref(false)
const rows = computed(() => items.value.map(toRow))

// What is in the search box; follows the URL when it changes some other way (back button)
const text = ref('')
watch(
  query,
  (q) => {
    if (q !== (text.value ?? '').trim()) text.value = q
  },
  { immediate: true },
)

// A new search starts again at page 1, once typing pauses
const typing = useDebounce(300)
function onInput(value: string | null) {
  typing.run(() => {
    const q = (value ?? '').trim()
    void router.replace({ query: { ...route.query, q: q || undefined, page: undefined } })
  })
}

function setPage(next: number) {
  void router.replace({ query: { ...route.query, page: next > 1 ? String(next) : undefined } })
}

// Another page size starts again at the first page; the default stays out of the URL
function setLimit(next: number) {
  const size = toPageSize(next)
  if (size === limit.value) return
  void router.replace({
    query: { ...route.query, page: undefined, limit: size === PAGE_SIZES[0] ? undefined : String(size) },
  })
}

const requests = useLatestRequest()
async function load() {
  const signal = requests.start()
  loading.value = true
  const request = { page: page.value, limit: limit.value, text: query.value, filters: filterValues.value, signal }
  const result = await search(request).catch(() => null)
  if (signal.aborted) return
  failed.value = result === null
  items.value = result?.docs ?? []
  total.value = result?.total ?? 0
  loading.value = false
}

watch([query, page, limit, filterKey], load, { immediate: true })

const status = computed(() => {
  if (loading.value) return 'Searching…'
  if (failed.value) return 'The search failed. Try again later.'
  if (!total.value)
    return query.value ? `No ${noun}${filterText} match “${query.value}”.` : `No ${noun}${filterText} found.`
  const first = (page.value - 1) * limit.value + 1
  const last = first + items.value.length - 1
  const matching = query.value ? ` matching “${query.value}”` : ''
  return `${noun.charAt(0).toUpperCase() + noun.slice(1)}${filterText}${matching}: ${first} to ${last} of ${total.value.toLocaleString('en-GB')}.`
})
</script>

<style scoped>
.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}
</style>
