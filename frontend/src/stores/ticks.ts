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

import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { api, type Tick } from '@/api/client'
import { useLatestRequest } from '@/composables/useLatestRequest'

/** Hours without a tick before the site warns that the tick is late */
export const OVERDUE_HOURS = 24

export const useTicksStore = defineStore('ticks', () => {
  const current = ref<Tick | null>(null)
  const failed = ref(false)
  // When the latest tick was last asked for (ms since the epoch)
  const checkedAt = ref<number | null>(null)

  // The latest tick (the API answers newest first)
  const loadCurrent = async () => {
    const { data, response } = await api.GET('/ebgs/v6/ticks').catch(() => ({ data: undefined, response: undefined }))
    failed.value = !response?.ok || !data
    current.value = data?.[0] ?? null
    checkedAt.value = Date.now()
  }

  // Whole hours from the latest tick to the last check, or null before both are known
  const hoursSinceTick = computed(() =>
    current.value && checkedAt.value !== null
      ? Math.floor((checkedAt.value - Date.parse(current.value.time)) / 3_600_000)
      : null,
  )
  // The simulation usually ticks daily; sometimes it doesn't tick at all (upstream #295)
  const overdue = computed(() => hoursSinceTick.value !== null && hoursSinceTick.value >= OVERDUE_HOURS)

  // Every tick in a window, newest first, for the tick page
  const history = ref<Tick[]>([])
  const historyLoading = ref(false)
  const historyFailed = ref(false)
  const historyRequests = useLatestRequest()

  const loadHistory = async (timeMin: number, timeMax: number) => {
    const signal = historyRequests.start()
    historyLoading.value = true
    const { data, response } = await api
      .GET('/ebgs/v6/ticks', { params: { query: { timeMin, timeMax } }, signal })
      .catch(() => ({ data: undefined, response: undefined }))
    // A newer request has aborted this one: its answer wins, whichever arrives first
    if (signal.aborted) return
    historyFailed.value = !response?.ok || !data
    history.value = data ?? []
    historyLoading.value = false
  }

  return {
    current,
    failed,
    checkedAt,
    hoursSinceTick,
    overdue,
    loadCurrent,
    history,
    historyLoading,
    historyFailed,
    loadHistory,
  }
})
