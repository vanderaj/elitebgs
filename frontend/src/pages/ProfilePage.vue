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

<!-- The logged-in user's account: details, what they monitor, and deleting the account -->
<template>
  <v-container>
    <h1 class="text-headline-large mb-4">Profile</h1>

    <template v-if="!auth.loaded" />
    <p v-else-if="deleted" role="status" class="text-body-large">
      Your account has been deleted, and you have been logged out on every device.
    </p>
    <login-prompt v-else-if="!user">Log in to see your profile.</login-prompt>
    <template v-else>
      <detail-list :items="details" class="mb-8" />
      <section aria-labelledby="profile-powerplay" class="mb-8">
        <h2 id="profile-powerplay" class="text-headline-small mb-2">PowerPlay</h2>
        <p class="mb-3">
          Pledge to the power you support in the game, and the home page offers lists of systems in a Boom that it could
          acquire or should reinforce.
        </p>
        <v-select
          class="pledge"
          label="Pledge to Power"
          :items="POWER_ITEMS"
          :model-value="auth.power"
          :disabled="auth.isBanned || pledging"
          :loading="pledging"
          :prepend-inner-icon="mdiChessQueen"
          @update:model-value="choosePower"
        />
        <p role="status" class="text-body-medium">{{ pledgeMessage }}</p>
      </section>
      <squadron-lists />

      <section v-for="list in lists" :key="list.kind" :aria-labelledby="`profile-${list.kind}`" class="mb-8">
        <h2 :id="`profile-${list.kind}`" class="text-headline-small mb-2">{{ list.field.label }}</h2>
        <p v-if="!list.entities.length">
          None. Choose <code>Monitor {{ list.noun }}</code> on a {{ list.noun }}'s page to add one.
        </p>
        <v-list v-else density="compact" class="monitored" :aria-label="list.field.label">
          <v-list-item v-for="entity in list.entities" :key="entity.id">
            <copy-name :name="entity.name"
              ><router-link class="entity-link" :to="list.route(entity.id)">{{ entity.name }}</router-link></copy-name
            >
            <template #append>
              <v-btn
                variant="text"
                size="small"
                :icon="mdiDelete"
                :aria-label="`Stop monitoring ${entity.name}`"
                :title="`Stop monitoring ${entity.name}`"
                :disabled="auth.isBanned"
                @click="remove(list.kind, entity)"
              />
            </template>
          </v-list-item>
        </v-list>
      </section>
      <p role="status" class="text-body-medium mb-4">{{ message }}</p>

      <section aria-labelledby="delete-account" class="mb-8">
        <h2 id="delete-account" class="text-headline-small mb-2">Delete your account</h2>
        <p class="mb-3">
          Deleting your account removes its record, including what you monitor and your squadron's factions, and logs
          you out on every device. You can log in again later, which starts a new account.
        </p>
        <v-btn color="error" variant="outlined" :prepend-icon="mdiAccountRemove" @click="confirming = true">
          Delete account
        </v-btn>
      </section>
    </template>

    <v-dialog v-model="confirming" max-width="440">
      <v-card title="Delete your account?">
        <v-card-text>
          Your account and everything you monitor are deleted. This can't be undone.
          <p v-if="failed" role="alert" class="mt-3 text-error">Could not delete your account. Try again later.</p>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn @click="confirming = false">Cancel</v-btn>
          <v-btn color="error" variant="flat" :loading="deleting" @click="deleteAccount">Delete account</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-container>
</template>

<script setup lang="ts">
import { mdiAccountRemove, mdiChessQueen, mdiDelete } from '@mdi/js'
import { useHead } from '@unhead/vue'
import { computed, ref } from 'vue'
import type { MonitoredEntity, MonitorKind } from '@/api/auth'
import type { Power } from '@/api/client'
import LoginPrompt from '@/components/account/LoginPrompt.vue'
import SquadronLists from '@/components/account/SquadronLists.vue'
import DetailList, { type DetailItem } from '@/components/bgs/DetailList.vue'
import CopyName from '@/components/bgs/CopyName.vue'
import { ACCESS_NAMES, FIELDS } from '@/fields'
import { useAuthStore } from '@/stores/auth'
import { POWERS } from '@/utils/powerplay'
import type { RouteLocationRaw } from 'vue-router'

useHead({ title: 'Profile' })
const auth = useAuthStore()
const user = computed(() => auth.user)

const details = computed((): DetailItem[] => [
  { field: FIELDS.username, value: user.value?.username },
  { field: FIELDS.discordId, value: user.value?.id },
  { field: FIELDS.access, value: user.value ? ACCESS_NAMES[user.value.access] : undefined },
])

function byName(entities: MonitoredEntity[] = []) {
  return [...entities].sort((a, b) => a.name.localeCompare(b.name))
}

const lists = computed(() => [
  {
    kind: 'factions' as const,
    noun: 'faction',
    field: FIELDS.monitoredFactions,
    entities: byName(user.value?.factions),
    route: (id: string): RouteLocationRaw => ({ name: 'faction-detail', params: { factionId: id } }),
  },
  {
    kind: 'systems' as const,
    noun: 'system',
    field: FIELDS.monitoredSystems,
    entities: byName(user.value?.systems),
    route: (id: string): RouteLocationRaw => ({ name: 'system-detail', params: { systemId: id } }),
  },
])

const message = ref('')

const POWER_ITEMS: { title: string; value: Power | null }[] = [
  { title: 'No pledge', value: null },
  ...POWERS.map((power) => ({ title: power, value: power })),
]
const pledging = ref(false)
const pledgeMessage = ref('')

async function choosePower(power: Power | null) {
  pledging.value = true
  const ok = await auth.setPower(power)
  pledging.value = false
  if (!ok) pledgeMessage.value = 'Could not save your pledge. Try again later.'
  else pledgeMessage.value = power ? `Saved: you are pledged to ${power}.` : 'Saved: you are not pledged to a power.'
}
async function remove(kind: MonitorKind, entity: MonitoredEntity) {
  const ok = await auth.setMonitored(kind, entity.id, false)
  message.value = ok
    ? `${entity.name} is no longer monitored.`
    : `Could not stop monitoring ${entity.name}. Try again later.`
}

const confirming = ref(false)
const deleting = ref(false)
const failed = ref(false)
const deleted = ref(false)
async function deleteAccount() {
  deleting.value = true
  failed.value = false
  const ok = await auth.deleteAccount()
  deleting.value = false
  if (ok) {
    confirming.value = false
    deleted.value = true
  } else {
    failed.value = true
  }
}
</script>

<style scoped>
.entity-link {
  color: rgb(var(--v-theme-secondary));
  text-decoration: underline;
}

.monitored,
.pledge {
  max-width: 560px;
}
</style>
