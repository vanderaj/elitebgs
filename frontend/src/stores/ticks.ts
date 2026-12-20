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
import { ref } from 'vue'
import { api, type Tick } from '@/api/client'

export const useTicksStore = defineStore('ticks', () => {
  const current = ref<Tick | null>(null)
  const failed = ref(false)

  // The latest tick (the API answers newest first)
  const loadCurrent = async () => {
    const { data, response } = await api.GET('/ebgs/v6/ticks').catch(() => ({ data: undefined, response: undefined }))
    failed.value = !response?.ok || !data
    current.value = data?.[0] ?? null
  }

  // Every tick in a window, newest first, for the tick page
  const history = ref<Tick[]>([])
  const historyLoading = ref(false)
  const historyFailed = ref(false)
  let latestRequest = 0

  const loadHistory = async (timeMin: number, timeMax: number) => {
    const request = ++latestRequest
    historyLoading.value = true
    const { data, response } = await api
      .GET('/ebgs/v6/ticks', { params: { query: { timeMin, timeMax } } })
      .catch(() => ({ data: undefined, response: undefined }))
    // A newer request has been made since: its answer wins, whichever arrives first
    if (request !== latestRequest) return
    historyFailed.value = !response?.ok || !data
    history.value = data ?? []
    historyLoading.value = false
  }

  return { current, failed, loadCurrent, history, historyLoading, historyFailed, loadHistory }
})
