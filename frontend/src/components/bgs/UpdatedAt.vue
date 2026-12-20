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

<!-- When data was last received, and whether that was after the latest tick (so it shows the
     current state), in words as well as colour. Compact (in tables) shows only how long ago;
     the full time is still in the markup and the tooltip. -->
<template>
  <span class="updated-at">
    <time v-if="!compact" :datetime="time">{{ full }}</time>
    <v-chip size="small" variant="tonal" :color="chip.color" :title="full">
      <v-icon :icon="chip.icon" start aria-hidden="true" />
      <time v-if="compact" :datetime="time">{{ chip.text }}</time>
      <template v-else>{{ chip.text }}</template>
    </v-chip>
  </span>
</template>

<script setup lang="ts">
import { mdiCheckCircle, mdiClockAlert, mdiHelpCircle } from '@mdi/js'
import { computed } from 'vue'
import { useTicksStore } from '@/stores/ticks'
import { formatAgo, isSinceTick } from '@/utils/bgs'
import { formatUtcDateTime } from '@/utils/time'

const props = defineProps<{ time: string; compact?: boolean }>()
const ticks = useTicksStore()

const full = computed(() => `${formatUtcDateTime(props.time)} UTC`)

const chip = computed(() => {
  const ago = formatAgo(props.time)
  const current = isSinceTick(props.time, ticks.current?.time)
  if (current === undefined) return { text: ago, color: undefined, icon: mdiHelpCircle }
  return current
    ? { text: `${ago}, this tick`, color: 'success', icon: mdiCheckCircle }
    : { text: `${ago}, before the last tick`, color: 'warning', icon: mdiClockAlert }
})
</script>

<style scoped>
.updated-at {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
}
</style>
