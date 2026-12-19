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
  <div id="app">
    <router-view />
  </div>
</template>

<script>
import { mapState } from 'vuex'

export default {
  name: 'App',
  computed: {
    ...mapState({
      themes: (state) => state.themes.themes
    }),
    theme: {
      get() {
        return this.$store.state.themes.theme
      },
      set(newTheme) {
        this.$store.commit('setTheme', newTheme)
      }
    }
  },
  beforeMount() {
    try {
      let stored = localStorage.getItem('theme')
      // Fix for moving from old theme object to new theme string
      if (stored !== 'light' && stored !== 'dark') {
        stored = null
      }
      if (stored) {
        this.theme = stored
      } else {
        this.theme = this.themes[0]
      }
      localStorage.setItem('theme', this.theme)
    } catch (err) {
      this.theme = this.themes[0]
      localStorage.setItem('theme', this.theme)
    }
  }
}
</script>
<style lang="sass">
@import '~vuetify/src/styles/styles.sass'

.custom-padding .v-expansion-panel-content__wrap
  padding: 0

.theme--dark.v-btn-toggle:not(.v-btn-toggle--dense) .v-btn.v-btn.v-size--default
  border-color: map-deep-get($material-dark, 'background') !important

.theme--light.v-btn-toggle:not(.v-btn-toggle--dense) .v-btn.v-btn.v-size--default
  border-color: map-deep-get($material-light, 'background') !important

.tab-background.theme--dark.v-tabs > .v-tabs-bar
  background-color: map-deep-get($material-dark, 'background') !important

.tab-background.theme--light.v-tabs > .v-tabs-bar
  background-color: map-deep-get($material-light, 'background') !important

@import '~@/assets/styles/highcharts/fonts.scss'

.theme--light
  @import '~@/assets/styles/highcharts/light.scss'

.theme--dark
  @import '~@/assets/styles/highcharts/dark.scss'
</style>
