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
  <v-card>
    <v-card-title> Monitored {{ entityName }} </v-card-title>
    <v-card-text>
      <v-simple-table class="elevation-1" dense>
        <thead>
          <tr>
            <th>Monitored {{ entityName }}</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="entity of entities" :key="entity.id">
            <td>{{ entity.name }}</td>
            <td>
              <v-btn icon color="error" @click="onDelete(entity.id)">
                <v-icon>delete</v-icon>
              </v-btn>
            </td>
          </tr>
        </tbody>
      </v-simple-table>
    </v-card-text>
  </v-card>
</template>

<script>
export default {
  name: 'MonitoredEntities',
  props: {
    entities: {
      type: Array,
      default() {
        return []
      }
    },
    entityName: {
      type: String,
      default: ''
    }
  },
  methods: {
    onDelete(id) {
      this.$emit('delete', id)
    }
  }
}
</script>

<style scoped></style>
