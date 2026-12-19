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
  <div>
    <h1>Profile Data</h1>
    <v-form>
      <!--      <v-row align="center">-->
      <!--        <v-col cols="3">-->
      <!--          <v-subheader>Commander Name</v-subheader>-->
      <!--        </v-col>-->
      <!--        <v-col cols="9">-->
      <!--          <v-text-field-->
      <!--            :value="authUser.commander"-->
      <!--            dense-->
      <!--            readonly>-->
      <!--          </v-text-field>-->
      <!--        </v-col>-->
      <!--      </v-row>-->
      <v-row align="center">
        <v-col cols="3">
          <v-subheader>Discord Name</v-subheader>
        </v-col>
        <v-col cols="9">
          <v-text-field :value="`${authUser.username}#${authUser.discriminator}`" dense readonly> </v-text-field>
        </v-col>
      </v-row>
      <v-row align="center">
        <v-col cols="3">
          <v-subheader>ID</v-subheader>
        </v-col>
        <v-col cols="3">
          <v-text-field :value="authUser._id" dense readonly />
        </v-col>
        <v-col cols="3">
          <!--          <v-subheader>Frontier ID</v-subheader>-->
          <v-subheader>Discord ID</v-subheader>
        </v-col>
        <v-col cols="3">
          <v-text-field :value="authUser.id" dense readonly />
        </v-col>
      </v-row>
      <v-row align="center">
        <v-col cols="3">
          <v-subheader>Access</v-subheader>
        </v-col>
        <v-col cols="3">
          <v-text-field :value="authUser.access" dense readonly />
        </v-col>
        <!--        <v-col cols="3">-->
        <!--          <v-subheader>Trusted</v-subheader>-->
        <!--        </v-col>-->
        <!--        <v-col cols="3">-->
        <!--          <v-checkbox-->
        <!--            v-model="authUser.trusted"-->
        <!--            dense-->
        <!--            readonly/>-->
        <!--        </v-col>-->
      </v-row>
      <v-row>
        <v-col cols="12" xs="12" sm="6">
          <monitored-entities entity-name="Factions" :entities="authUser.factions" @delete="deleteFaction" />
        </v-col>
        <v-col cols="12" xs="12" sm="6">
          <monitored-entities entity-name="Systems" :entities="authUser.systems" @delete="deleteSystem" />
        </v-col>
      </v-row>
    </v-form>
  </div>
</template>

<script>
import { mapState } from 'vuex'
import MonitoredEntities from '@/components/profile/MonitoredEntities'

export default {
  name: 'ProfileData',
  components: {
    'monitored-entities': MonitoredEntities
  },
  computed: {
    ...mapState({
      authUser: (state) => state.auth.user
    })
  },
  created() {
    this.$store.dispatch('checkAuthenticated')
    this.$store.dispatch('fetchAuthUser')
  },
  methods: {
    deleteFaction(id) {
      this.$store.dispatch('deleteUserFaction', id)
    },
    deleteSystem(id) {
      this.$store.dispatch('deleteUserSystem', id)
    }
  }
}
</script>

<style scoped></style>
