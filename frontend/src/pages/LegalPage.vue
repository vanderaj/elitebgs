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
  <v-container class="prose">
    <h1 class="text-headline-large mb-4">{{ page.title }}</h1>
    <component :is="page.text" />
    <p><router-link :to="{ name: 'about' }">About Elite BGS</router-link></p>
  </v-container>
</template>

<script setup lang="ts">
import { useHead } from '@unhead/vue'
import { computed } from 'vue'
import DisclaimerText from '@/components/legal/DisclaimerText.vue'
import PrivacyPolicyText from '@/components/legal/PrivacyPolicyText.vue'
import TermsText from '@/components/legal/TermsText.vue'

export type LegalDocument = 'terms' | 'disclaimer' | 'privacy'

const props = defineProps<{ doc: LegalDocument }>()

const PAGES = {
  terms: { title: 'Terms and Conditions', text: TermsText },
  disclaimer: { title: 'Disclaimer', text: DisclaimerText },
  privacy: { title: 'Privacy Policy', text: PrivacyPolicyText },
}

const page = computed(() => PAGES[props.doc])

useHead({ title: () => page.value.title })
</script>
