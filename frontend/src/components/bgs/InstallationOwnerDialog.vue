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

<!-- A logged-in commander sets an installation's owner to one of the factions in its system:
     EDDN names an owner only when a conflict stakes the installation, so a commander who has
     scanned it in the game can say who owns it. A newer conflict replaces the choice. -->
<template>
  <v-dialog :model-value="installation !== null" max-width="480" @update:model-value="close">
    <v-card :title="`Who owns ${installation?.name ?? ''}?`">
      <v-card-text>
        <p class="mb-4">
          Choose the faction you saw owning it in the game, such as from a data link scan. A conflict over it reported
          later replaces your choice. Administrators can see who set an owner.
        </p>
        <v-select
          v-model="factionId"
          label="Owner"
          :items="factions"
          item-title="name"
          item-value="id"
          :error-messages="message ? [message] : []"
        />
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn @click="close">Cancel</v-btn>
        <v-btn color="primary" variant="flat" :disabled="!factionId" :loading="saving" @click="save">Save owner</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { setInstallationOwner } from '@/api/installations'

/** installation: the one being edited, or null when the dialog is closed */
const { installation, factions } = defineProps<{
  installation: { id: string; name: string; ownerId?: string | undefined } | null
  /** the factions now in the installation's system */
  factions: { id: string; name: string }[]
}>()
const emit = defineEmits<{ close: []; saved: [] }>()

const factionId = ref<string | null>(null)
const saving = ref(false)
const message = ref('')

// Each time it opens: the current owner chosen, when it is one of the system's factions
watch(
  () => installation,
  (next) => {
    message.value = ''
    factionId.value = next?.ownerId && factions.some((f) => f.id === next.ownerId) ? next.ownerId : null
  },
)

function close() {
  if (!saving.value) emit('close')
}

async function save() {
  if (!installation || !factionId.value) return
  saving.value = true
  const result = await setInstallationOwner(installation.id, factionId.value).catch(() => ({
    ok: false as const,
    message: 'The owner could not be set. Try again later.',
  }))
  saving.value = false
  if (result.ok) emit('saved')
  else message.value = result.message
}
</script>
