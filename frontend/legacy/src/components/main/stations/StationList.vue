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
    <h1>Stations</h1>
    <v-form>
      <h4>Filter Station</h4>
      <v-row>
        <v-col cols="12" sm="6">
          <v-text-field v-model="stationName" hint="Carpini Terminal" label="Station Name"></v-text-field>
        </v-col>
      </v-row>
    </v-form>
    <v-data-table
      class="elevation-1"
      :headers="headers"
      :items="stations"
      :page.sync="page"
      :server-items-length="totalStations"
      :items-per-page="10"
      :footer-props="tableFooter"
      :loading="loading"
    >
      <template v-slot:item.name="{ item }">
        <router-link :to="{ name: 'station-detail', params: { stationId: item._id } }">{{ item.name }}</router-link>
      </template>
    </v-data-table>
  </div>
</template>

<script>
import { mapGetters, mapMutations } from 'vuex'
import { debounceTime, switchMap } from 'rxjs/operators'

export default {
  name: 'StationList',
  // Todo: See issue https://github.com/vuetifyjs/vuetify/issues/13378
  // metaInfo: {
  //   title: 'Station Search - Elite BGS'
  // },
  data() {
    return {
      stationName: '',
      headers: [
        {
          text: 'Station Name',
          value: 'name'
        },
        {
          text: 'System Name',
          value: 'system'
        },
        {
          text: 'Station Type',
          value: 'government'
        },
        {
          text: 'Station Government',
          value: 'government'
        },
        {
          text: 'Allegiance',
          value: 'allegiance'
        },
        {
          text: 'Economy',
          value: 'economy'
        },
        {
          text: 'State',
          value: 'state'
        }
      ],
      tableFooter: {
        disableItemsPerPage: true,
        showFirstLastPage: true,
        showCurrentPage: true
      },
      page: 1,
      totalStations: 0,
      loading: false
    }
  },
  created() {
    this.fetchStations()
    this.$watchAsObservable('stationName')
      .pipe(debounceTime(300))
      .pipe(
        switchMap((value) => {
          this.loading = true
          return this.$store.dispatch('fetchStations', {
            page: this.page,
            beginsWith: value.newValue.trim()
          })
        })
      )
      .subscribe((stationsPaginated) => {
        this.setStations(stationsPaginated.docs)
        this.totalStations = stationsPaginated.total
        this.loading = false
      })
  },
  computed: {
    ...mapGetters({
      stations: 'friendlyStations'
    })
  },
  watch: {
    page() {
      this.fetchStations()
    }
  },
  methods: {
    ...mapMutations(['setStations']),
    async fetchStations() {
      this.loading = true
      let stationsPaginated = await this.$store.dispatch('fetchStations', {
        page: this.page,
        beginsWith: this.stationName.trim()
      })
      this.setStations(stationsPaginated.docs)
      this.totalStations = stationsPaginated.total
      this.loading = false
    }
  }
}
</script>

<style scoped></style>
