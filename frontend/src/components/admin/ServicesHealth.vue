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

<!-- The admin page's Health tab: whether each service is up, as the backend's check of their
     /health found it, with the EDDN listener's queue and rejections. Checks again every 30
     seconds while it is shown. -->
<template>
  <section aria-labelledby="services-health">
    <div class="d-flex flex-wrap align-center ga-4 mb-2">
      <h2 id="services-health" class="text-headline-small">Services</h2>
      <v-btn variant="tonal" :prepend-icon="mdiRefresh" :loading="loading" @click="load">Check now</v-btn>
    </div>
    <!-- Only the summary is a live region, so a refresh that changes nothing isn't announced -->
    <p role="status" class="text-body-large mb-1">{{ summary }}</p>
    <p v-if="report" class="text-body-medium text-medium-emphasis mb-4">
      Checked at {{ formatUtcTime(report.checkedAt) }} UTC; checked again every 30 seconds.
    </p>

    <v-row v-if="cards.length">
      <v-col v-for="{ service, facts, queue, rejections } in cards" :key="service.name" cols="12" md="6">
        <v-card variant="outlined" class="h-100">
          <v-card-title class="d-flex flex-wrap align-center ga-2">
            <h3 class="text-title-large">{{ service.name }}</h3>
            <v-chip :color="STATUS_COLOR[service.status]" size="small" variant="tonal">
              <v-icon :icon="STATUS_ICON[service.status]" start />{{ STATUS_TEXT[service.status] }}
            </v-chip>
          </v-card-title>
          <v-card-text>
            <dl class="facts">
              <template v-for="fact in facts" :key="fact.label">
                <dt>{{ fact.label }}</dt>
                <dd>{{ fact.value }}</dd>
              </template>
              <template v-if="service.name === 'EDDN listener' && rate !== undefined">
                <dt>Messages per minute</dt>
                <dd>{{ formatCount(Math.round(rate)) }}</dd>
              </template>
            </dl>
            <p v-if="service.status === 'not-configured'">Elite BGS has no address for it, so it isn't checked.</p>
          </v-card-text>

          <template v-if="service.name === 'EDDN listener'">
            <v-table v-if="queue" density="compact">
              <caption class="text-left px-4 text-title-small">
                EDDN queue
              </caption>
              <thead>
                <tr>
                  <th scope="col">Messages</th>
                  <th scope="col" class="text-end">Count</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="[label, key] in QUEUE_ROWS" :key="key">
                  <th scope="row" class="font-weight-regular">{{ label }}</th>
                  <td class="text-end">{{ formatCount(queue[key]) }}</td>
                </tr>
                <tr v-if="queue.maxWaiting !== undefined">
                  <th scope="row" class="font-weight-regular">
                    Most waiting at once<template v-if="queue.maxWaitingAt">
                      (at {{ formatUtcDateTime(queue.maxWaitingAt) }} UTC)</template
                    >
                  </th>
                  <td class="text-end">{{ formatCount(queue.maxWaiting) }}</td>
                </tr>
              </tbody>
            </v-table>
            <v-table v-if="rejections.length" density="compact">
              <caption class="text-left px-4 pt-4 text-title-small">
                Messages turned away since start
              </caption>
              <thead>
                <tr>
                  <th scope="col">Reason</th>
                  <th scope="col" class="text-end">Messages</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="r in rejections" :key="r.reason">
                  <td>
                    <code>{{ r.reason }}</code>
                  </td>
                  <td class="text-end">{{ formatCount(r.count) }}</td>
                </tr>
              </tbody>
            </v-table>
          </template>
        </v-card>
      </v-col>
    </v-row>
  </section>
</template>

<script setup lang="ts">
import { mdiAlertCircle, mdiCheckCircle, mdiCloseCircle, mdiMinusCircle, mdiRefresh } from '@mdi/js'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { type HealthReport, type ServiceStatus, fetchHealth } from '@/api/admin'
import { useLatestRequest } from '@/composables/useLatestRequest'
import { formatCount } from '@/utils/bgs'
import { STATUS_TEXT, factsOf, messageCount, messagesPerMinute, queueOf, rejectionsOf } from '@/utils/health'
import { formatUtcDateTime, formatUtcTime } from '@/utils/time'

const REFRESH_MS = 30_000

const QUEUE_ROWS: readonly (readonly [string, 'running' | 'waiting' | 'done' | 'failed' | 'dropped'])[] = [
  ['Being processed', 'running'],
  ['Waiting', 'waiting'],
  ['Done since start', 'done'],
  ['Failed', 'failed'],
  ['Dropped (queue full)', 'dropped'],
]

const STATUS_ICON: Readonly<Record<ServiceStatus, string>> = {
  up: mdiCheckCircle,
  unhealthy: mdiAlertCircle,
  unreachable: mdiCloseCircle,
  'not-configured': mdiMinusCircle,
}

const STATUS_COLOR: Readonly<Record<ServiceStatus, string | undefined>> = {
  up: 'success',
  unhealthy: 'warning',
  unreachable: 'error',
  'not-configured': undefined,
}

const report = shallowRef<HealthReport | null>(null)
const failed = ref(false)
const loading = ref(false)
const rate = ref<number | undefined>()
let lastCount: { messages: number; at: number } | undefined
let timer: ReturnType<typeof setInterval> | undefined
const requests = useLatestRequest()

async function load(): Promise<void> {
  const signal = requests.start()
  loading.value = true
  try {
    const next = await fetchHealth({ signal })
    if (signal.aborted) return
    const listener = next.services.find((s) => s.name === 'EDDN listener')
    const messages = listener && messageCount(listener)
    if (messages === undefined) {
      lastCount = undefined
      rate.value = undefined
    } else {
      const current = { messages, at: Date.parse(next.checkedAt) }
      rate.value = messagesPerMinute(lastCount, current) ?? rate.value
      lastCount = current
    }
    report.value = next
    failed.value = false
  } catch {
    if (!signal.aborted) failed.value = true
  } finally {
    if (!signal.aborted) loading.value = false
  }
}

// Each card's contents, worked out once per report
const cards = computed(() =>
  (report.value?.services ?? []).map((service) => ({
    service,
    facts: factsOf(service, Date.parse(report.value?.checkedAt ?? '') || Date.now()),
    queue: queueOf(service),
    rejections: rejectionsOf(service),
  })),
)

const summary = computed(() => {
  if (failed.value) return 'Couldn’t check the services. Elite BGS will try again in 30 seconds.'
  if (!report.value) return 'Checking the services…'
  const attention = report.value.services.filter((s) => s.status === 'unhealthy' || s.status === 'unreachable')
  if (!attention.length) return 'Every configured service is up.'
  return `Needs attention: ${attention.map((s) => `${s.name} (${STATUS_TEXT[s.status].toLowerCase()})`).join(', ')}.`
})

onMounted(() => {
  void load()
  timer = setInterval(() => void load(), REFRESH_MS)
})

onBeforeUnmount(() => {
  clearInterval(timer)
})
</script>

<style scoped>
.facts {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 0.25rem 1rem;
}

.facts dt {
  font-weight: 500;
}

.facts dd {
  margin: 0;
}
</style>
