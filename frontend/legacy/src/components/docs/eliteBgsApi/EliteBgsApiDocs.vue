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
  <!-- The old Swagger 2 viewer cannot read the OpenAPI 3.1 spec; the Vue 3 site gets a new one. -->
  <v-card>
    <v-card-title>API reference</v-card-title>
    <v-card-text>
      The Elite BGS API is described by an OpenAPI 3.1 specification. Browse it, and try requests, in the
      <a href="/api/ebgs/v6/docs" target="_blank" rel="noopener noreferrer">API reference</a>, or download
      <a href="/api/ebgs/v6/openapi.json" target="_blank" rel="noopener noreferrer">openapi.json</a> to generate a
      client.
    </v-card-text>
  </v-card>
</template>

<script>
export default {
  name: 'EliteBgsApiDocs'
}
</script>

<style scoped></style>
