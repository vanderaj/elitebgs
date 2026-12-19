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
    <template v-if="selectedSpecDoc">
      <h1>{{ selectedSpecDoc.info.title }}</h1>
      <h2>{{ selectedSpecDoc.info.description }}</h2>
      <h3>Version {{ selectedSpecDoc.info.version }}</h3>
      <v-row class="mt-4">
        <template v-for="path in paths">
          <v-col cols="12" xs="12" sm="6" md="4" lg="3" v-for="method in getMethods(path[0])" :key="path[0] + method">
            <v-card>
              <v-card-title> Endpoint {{ path[0] }} </v-card-title>
              <v-card-subtitle>
                Method {{ method.toUpperCase() }}
                <v-chip color="error" dark v-if="path[1][method].deprecated"> Deprecated</v-chip>
              </v-card-subtitle>
              <v-card-text> {{ path[1][method].description }}</v-card-text>
              <v-card-actions>
                <v-btn text color="primary" @click="tryApi(path[0], method)"> Try API </v-btn>
              </v-card-actions>
            </v-card>
          </v-col>
        </template>
      </v-row>
      <swagger-try-api v-model="tryApiOpen" :path="tryApiPath" :method="tryApiMethod"></swagger-try-api>
    </template>
  </div>
</template>

<script>
import { mapGetters, mapState } from 'vuex'
import SwaggerTryApi from '@/components/swagger/SwaggerTryApi'

export default {
  name: 'SwaggerHome',
  components: {
    'swagger-try-api': SwaggerTryApi
  },
  data() {
    return {
      tryApiOpen: false,
      tryApiPath: '',
      tryApiMethod: ''
    }
  },
  computed: {
    ...mapState({
      selectedSpecDoc: (state) => state.tryApi.specDoc
    }),
    ...mapGetters({
      paths: 'getPaths',
      definitions: 'getDefinitions',
      getMethods: 'getMethods'
    })
  },
  methods: {
    tryApi(path, method) {
      this.tryApiPath = path
      this.tryApiMethod = method
      this.tryApiOpen = true
    }
  }
}
</script>

<style scoped></style>
