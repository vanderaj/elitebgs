/*
 * Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { ref, shallowRef, watch, type MaybeRefOrGetter, type Ref, type ShallowRef, toValue } from 'vue'
import { useLatestRequest } from './useLatestRequest'

/** The page sizes the API serves (its `limit`), smallest first. */
export const PAGE_SIZES = [10, 25, 50] as const
export type PageSize = (typeof PAGE_SIZES)[number]

/** A column to sort by, as Vuetify's tables give it. */
export interface SortItem {
  key: string
  order?: boolean | 'asc' | 'desc'
}

/** Which page to load: its number, its size and the order. */
export interface PageRequest {
  page: number
  limit: PageSize
  sortBy: SortItem[]
}

/** A page of an API list, or undefined when the request failed. */
export type PageLoader = (
  key: string,
  request: PageRequest,
  signal: AbortSignal,
) => Promise<{ docs?: unknown; total?: number } | undefined>

export interface PagedList<T> {
  page: Ref<number>
  limit: Ref<PageSize>
  sortBy: Ref<SortItem[]>
  items: ShallowRef<T[]>
  total: Ref<number>
  loading: Ref<boolean>
  failed: Ref<boolean>
  /** load the current page again (after a change to what it lists) */
  reload: () => void
}

/** The page size Vuetify's footer chose, as one the API serves (the first, for anything else). */
export function toPageSize(value: number): PageSize {
  return PAGE_SIZES.find((size) => size === value) ?? PAGE_SIZES[0]
}

/** The page sizes worth offering for `total` results: only the first when one page holds them all. */
export function pageSizeOptions(total: number): number[] {
  return total > PAGE_SIZES[0] ? [...PAGE_SIZES] : [PAGE_SIZES[0]]
}

/**
 * One page at a time of an API list for a record (a system's stations, say): loads again when
 * the page, its size, the order or the record changes, going back to page 1 for anything but a
 * new page, and drops answers that a newer request has overtaken.
 */
export function usePagedList<T>(
  key: MaybeRefOrGetter<string>,
  load: PageLoader,
  { sortBy: initialSort = [] }: { sortBy?: SortItem[] } = {},
): PagedList<T> {
  const page = ref(1)
  const limit = ref<PageSize>(PAGE_SIZES[0])
  const sortBy = ref<SortItem[]>(initialSort)
  const items = shallowRef<T[]>([])
  const total = ref(0)
  const loading = ref(false)
  const failed = ref(false)
  const requests = useLatestRequest()
  // Bumped to load the same page again
  const version = ref(0)

  watch(
    () => [toValue(key), limit.value, JSON.stringify(sortBy.value)],
    () => (page.value = 1),
  )
  watch(
    () => [toValue(key), page.value, limit.value, JSON.stringify(sortBy.value), version.value] as const,
    async ([id, p, size]) => {
      const signal = requests.start()
      loading.value = true
      const data = await load(id, { page: p, limit: size, sortBy: sortBy.value }, signal).catch(() => undefined)
      if (signal.aborted) return
      failed.value = !data
      items.value = (data?.docs as T[] | undefined) ?? []
      total.value = data?.total ?? 0
      loading.value = false
    },
    { immediate: true },
  )
  return { page, limit, sortBy, items, total, loading, failed, reload: () => version.value++ }
}
