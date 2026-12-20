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
  <v-app v-scroll="onScroll">
    <v-theme-provider root>
      <router-view />
    </v-theme-provider>
    <scroller :scroll-position="scrollPosition" />
  </v-app>
</template>

<script>
import { mapState } from 'vuex'
import Scroller from '@/components/Scroller'

export default {
  name: 'MainLayout',
  components: {
    scroller: Scroller
  },
  data() {
    return {
      scrollPosition: 0
    }
  },
  computed: {
    ...mapState({
      theme: (state) => state.themes.theme,
      themes: (state) => state.themes.themes
    })
  },
  watch: {
    theme() {
      this.$vuetify.theme.dark = this.theme === this.themes[1]
    }
  },
  created() {
    this.$store.dispatch('checkAuthenticated')
    this.$store.dispatch('fetchAuthUser')
    this.$store.dispatch('fetchAllIds')
    this.$vuetify.theme.dark = this.theme === this.themes[1]
  },
  methods: {
    onScroll(e) {
      this.scrollPosition = e.target.scrollingElement.scrollTop
    }
  }
}
</script>
