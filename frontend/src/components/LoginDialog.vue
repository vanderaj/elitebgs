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

<template>
  <v-dialog v-model="open" max-width="360">
    <v-card title="Log in">
      <v-card-text>Log in with your Discord account.</v-card-text>
      <v-card-actions>
        <v-btn block color="secondary" variant="flat" :href="loginUrl">
          Log in with <img :src="discordLogo" alt="Discord" class="discord-logo" />
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { loginUrl } from '@/api/auth'
import discordLogo from '@/assets/discord-logo-text-logo.svg'

const open = defineModel<boolean>({ required: true })
</script>

<style scoped>
.discord-logo {
  height: 24px;
  padding-left: 4px;
}
</style>
