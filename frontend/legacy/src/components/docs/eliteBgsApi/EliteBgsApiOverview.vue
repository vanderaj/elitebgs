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
    <h1>A Historical API</h1>
    <h3>
      For ultimate immersion and BGS control, we require not only the latest data but also historical ones. ELITE BGS
      API is a step in that direction. It stores information which changes regularly in a historical format. Thus, one
      can always look up the events that led to the current Civil War for instance.
    </h3>
    <h2>API</h2>
    <v-card>
      <v-card-title>Access</v-card-title>
      <v-card-text>
        The API is read-only and needs no key. Send GET requests from a server or straight from a browser (any origin
        may call it). Each IP address may make a limited number of requests per minute; the
        <code>RateLimit</code> and <code>RateLimit-Policy</code> response headers show how many are left, and a 429
        response says how long to wait.
      </v-card-text>
    </v-card>
    <v-card class="mt-2">
      <v-card-title>Endpoints</v-card-title>
      <v-card-text>
        <div>
          <h3>Factions</h3>
          <code>https://elitebgs.app/api/ebgs/v6/factions?&lt;params&gt;</code>
          <h3>Systems</h3>
          <code>https://elitebgs.app/api/ebgs/v6/systems?&lt;params&gt;</code>
          <h3>Stations</h3>
          <code>https://elitebgs.app/api/ebgs/v6/stations?&lt;params&gt;</code>
          <h3>Ticks</h3>
          <code>https://elitebgs.app/api/ebgs/v6/ticks?&lt;params&gt;</code>
          <h3>Display names for game values</h3>
          <code>https://elitebgs.app/api/ingameids/all</code>
          <h3>Chart images</h3>
          <code>https://elitebgs.app/api/chartgenerator/factions/influence?name=&lt;faction&gt;</code>
        </div>
      </v-card-text>
    </v-card>
    <v-card class="mt-2">
      <v-card-title>How to use it</v-card-title>
      <v-card-text>
        <ul>
          <li>
            Factions, systems and stations need at least one filter, such as <code>name</code>. Results come 10 per
            page; ask for more with <code>page</code>.
          </li>
          <li>
            Name filters ignore case. Repeat a filter (<code>name=a&amp;name=b</code>) to match any of its values.
          </li>
          <li>
            Add <code>timeMin</code> and <code>timeMax</code> (milliseconds since 1970) to get a history of changes, or
            <code>count</code> for the latest few entries.
          </li>
          <li>A parameter with an invalid value gets a 400 response that names it.</li>
        </ul>
        Every endpoint, parameter and field is described in the
        <a href="/api/ebgs/v6/docs" target="_blank" rel="noopener noreferrer">API reference</a>, generated from the
        <a href="/api/ebgs/v6/openapi.json" target="_blank" rel="noopener noreferrer">OpenAPI 3.1 specification</a>.
      </v-card-text>
    </v-card>
    <v-card class="mt-2">
      <v-card-title>Versions</v-card-title>
      <v-card-text>
        This is version 6 of the API. Its full version, such as <code>6.0.0</code>, is in the
        <code>API-Version</code> header of every response. Fixes and additions (new endpoints, parameters or fields)
        keep the <code>/v6</code> path, so ignore fields you don't know. A change that would break existing clients
        gets a new path. Version 5, the original Elite BGS API, is no longer served. The
        <a href="https://github.com/vanderaj/elitebgs/blob/master/openapi/CHANGELOG.md" target="_blank" rel="noopener noreferrer">changelog</a>
        lists what changed.
      </v-card-text>
    </v-card>
  </div>
</template>

<script>
export default {
  name: 'EliteBgsApiOverview'
}
</script>

<style scoped></style>
