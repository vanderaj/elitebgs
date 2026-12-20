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

<!-- Start or stop monitoring a faction or system. Only for logged-in users; the result is
     announced (role="status") as well as shown on the button. -->
<template>
  <div v-if="auth.authenticated" class="d-flex flex-wrap align-center ga-3">
    <v-btn
      :color="monitored ? undefined : 'primary'"
      :variant="monitored ? 'outlined' : 'flat'"
      :prepend-icon="monitored ? mdiEyeOff : mdiEye"
      :loading="busy"
      @click="toggle"
    >
      {{ monitored ? 'Stop monitoring' : `Monitor ${noun}` }}
    </v-btn>
    <span role="status" class="text-body-medium">{{ message }}</span>
  </div>
</template>

<script setup lang="ts">
import { mdiEye, mdiEyeOff } from '@mdi/js'
import { computed, ref } from 'vue'
import type { MonitorKind } from '@/api/auth'
import { useAuthStore } from '@/stores/auth'

const props = defineProps<{ kind: MonitorKind; id: string; name: string }>()
const auth = useAuthStore()

const noun = computed(() => (props.kind === 'factions' ? 'faction' : 'system'))
const monitored = computed(() => auth.isMonitored(props.kind, props.id))
const busy = ref(false)
const message = ref('')

const toggle = async () => {
  const on = !monitored.value
  busy.value = true
  const ok = await auth.setMonitored(props.kind, props.id, on)
  busy.value = false
  message.value = ok
    ? `${props.name} ${on ? 'is now monitored' : 'is no longer monitored'}.`
    : `Could not ${on ? 'monitor' : 'stop monitoring'} ${props.name}. Try again later.`
}
</script>
