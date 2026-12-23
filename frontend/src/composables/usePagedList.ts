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

/** A page of an API list, or undefined when the request failed. */
export type PageLoader = (
  key: string,
  page: number,
  signal: AbortSignal,
) => Promise<{ docs?: unknown; total?: number } | undefined>

export interface PagedList<T> {
  page: Ref<number>
  items: ShallowRef<T[]>
  total: Ref<number>
  loading: Ref<boolean>
  failed: Ref<boolean>
}

/**
 * One page at a time of an API list for a record (a system's stations, say): loads again when
 * the page or the record changes, going back to page 1 for another record, and drops answers
 * that a newer request has overtaken.
 */
export function usePagedList<T>(key: MaybeRefOrGetter<string>, load: PageLoader): PagedList<T> {
  const page = ref(1)
  const items = shallowRef<T[]>([])
  const total = ref(0)
  const loading = ref(false)
  const failed = ref(false)
  const requests = useLatestRequest()

  watch(
    () => toValue(key),
    () => (page.value = 1),
  )
  watch(
    () => [toValue(key), page.value] as const,
    async ([id, p]) => {
      const signal = requests.start()
      loading.value = true
      const data = await load(id, p, signal).catch(() => undefined)
      if (signal.aborted) return
      failed.value = !data
      items.value = (data?.docs as T[] | undefined) ?? []
      total.value = data?.total ?? 0
      loading.value = false
    },
    { immediate: true },
  )
  return { page, items, total, loading, failed }
}
