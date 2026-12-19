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
    <h1>Overview</h1>
    <v-card class="mt-2">
      <v-card-title> User Overview </v-card-title>
      <v-card-text>
        Total Number of Users: {{ userCount }}
        <br />
        Latest User: {{ latestUser }}
      </v-card-text>
    </v-card>
  </div>
</template>

<script>
export default {
  name: 'AdminData',
  data() {
    return {
      userCount: 0,
      latestUser: ''
    }
  }
}
</script>

<style scoped></style>
