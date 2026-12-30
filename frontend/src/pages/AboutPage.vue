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
  <v-container>
    <v-row align="center">
      <v-col cols="12" md="4" class="d-flex justify-center">
        <v-img :src="logo" alt="" max-height="240" width="240" />
      </v-col>
      <v-col cols="12" md="8" class="prose">
        <h1 class="text-headline-large mb-4">The Elite BGS EDCD Edition</h1>
        <p class="text-body-large">
          Elite BGS tracks the background simulation (BGS) of Elite Dangerous. It records the factions, systems and
          stations that players report through EDDN, keeps their full history, and shows influence and states over time.
          It also compares station markets, to show where a commodity pays best. Forget spreadsheets!
        </p>
        <v-btn class="mr-2 mb-2" color="primary" :to="{ name: 'guide' }">Guide</v-btn>
        <v-btn class="mb-2" color="primary" variant="outlined" :href="SOURCE" target="_blank" rel="noopener noreferrer">
          Source code
        </v-btn>
      </v-col>
    </v-row>

    <section aria-labelledby="features" class="my-8">
      <h2 id="features" class="text-headline-small mb-4">What it does</h2>
      <v-row>
        <v-col v-for="feature in FEATURES" :key="feature.title" cols="12" sm="6" lg="3">
          <v-card class="h-100 text-center pa-4" variant="tonal">
            <v-icon :icon="feature.icon" size="64" />
            <h3 class="text-title-large my-2">{{ feature.title }}</h3>
            <p class="text-body-medium">{{ feature.text }}</p>
          </v-card>
        </v-col>
      </v-row>
    </section>

    <section aria-labelledby="thanks" class="prose my-8">
      <h2 id="thanks" class="text-headline-small">Thank you</h2>
      <div class="d-flex align-center ga-4 my-4">
        <img :src="garudLogo" alt="" width="96" height="96" />
        <h3 class="ma-0">Cmdr Garud</h3>
      </div>
      <p>
        Cmdr Garud created Elite BGS in 2017 and wrote most of it over the years that followed: the EDDN listener that
        records what commanders report, the historical API that lets anyone look back at the events behind a war or an
        election, the influence and state charts, the trends of pending and recovering states, and the tick tracker. He
        built it for the community, with the support of his squadron,
        <a href="https://knightsofkarma.com" target="_blank" rel="noopener noreferrer">Knights of Karma</a>, and ran it
        at elitebgs.app for commanders and squadrons across the galaxy.
      </p>
      <p>
        The EDCD Edition carries his work forward on a current platform, with a rewritten website, an updated back end
        and version 6 of the API. Everything here stands on what he designed.
      </p>
      <p>
        Thank you also to everyone who has contributed code, bug reports and ideas to Elite BGS. See the
        <a :href="`${SOURCE}/graphs/contributors`" target="_blank" rel="noopener noreferrer">list of contributors</a>.
      </p>
    </section>

    <section aria-labelledby="community" class="my-8">
      <h2 id="community" class="text-headline-small mb-4">Get in touch</h2>
      <v-row>
        <v-col v-for="link in LINKS" :key="link.title" cols="12" sm="6" lg="3">
          <v-card
            class="h-100 d-flex flex-column align-center pa-4"
            :href="link.url"
            target="_blank"
            rel="noopener noreferrer"
          >
            <v-icon :icon="link.icon" size="64" color="primary" aria-hidden="true" />
            <v-card-text class="text-center text-body-large">{{ link.title }}</v-card-text>
          </v-card>
        </v-col>
      </v-row>
    </section>

    <section aria-labelledby="legal" class="prose my-8">
      <h2 id="legal" class="text-headline-small">Legal</h2>
      <ul>
        <li><router-link :to="{ name: 'tandc' }">Terms and Conditions</router-link></li>
        <li><router-link :to="{ name: 'disclaimer' }">Disclaimer</router-link></li>
        <li><router-link :to="{ name: 'privacy-policy' }">Privacy Policy</router-link></li>
      </ul>
    </section>

    <footer aria-labelledby="powered-by" class="my-8">
      <h2 id="powered-by" class="text-title-large mb-4">Powered by</h2>
      <!-- In the order a piece of BGS data meets them: from the game's players to the browser -->
      <ul class="tech-list prose">
        <li v-for="tech in POWERED_BY" :key="tech.name">
          <a :href="tech.url" target="_blank" rel="noopener noreferrer">{{ tech.name }}</a>
          <span class="text-medium-emphasis">: {{ tech.role }}</span>
        </li>
      </ul>
      <div class="prose text-body-small mt-6">
        <p>Elite BGS © 2017-2026 Elite BGS Contributors and Cmdr Garud</p>
        <p>
          All product and service names are property of their respective owners, and are used here only to identify
          them. Their use does not imply endorsement or affiliation.
        </p>
      </div>
    </footer>
  </v-container>
</template>

<script setup lang="ts">
import { mdiAlarm, mdiChartLine, mdiCompareHorizontal, mdiForumOutline, mdiHistory, mdiSourceRepository } from '@mdi/js'
import { useHead } from '@unhead/vue'
import logo from '@/assets/bgs-logo.svg'
import garudLogo from '@/assets/logos/garud-logo.svg'

useHead({ title: 'About' })

const SOURCE = 'https://github.com/vanderaj/elitebgs'

const FEATURES = [
  {
    icon: mdiChartLine,
    title: 'Charts',
    text: 'Influence and states of every faction, drawn from the recorded history.',
  },
  {
    icon: mdiHistory,
    title: 'History',
    text: 'Every change to factions, systems and stations is kept, back to when it was first seen.',
  },
  {
    icon: mdiCompareHorizontal,
    title: 'Pending and recovering states',
    text: 'See which states are coming and going, with their current trend.',
  },
  { icon: mdiAlarm, title: 'Tick', text: 'When the background simulation last updated, and every tick before it.' },
]

// Generic icons, not the services' logos: their brand rules aren't the site's to follow
const LINKS = [
  { title: 'EDCD Discord server', url: 'https://discord.gg/0uwCh6R62aQ0eeAX', icon: mdiForumOutline },
  { title: 'Source code and issues on GitHub', url: SOURCE, icon: mdiSourceRepository },
]

const POWERED_BY = [
  { name: 'EDDN', url: 'https://github.com/EDCD/EDDN', role: 'the live feed of what players’ tools report' },
  { name: 'ZeroMQ', url: 'https://zeromq.org/', role: 'carries the EDDN feed' },
  { name: 'EDCD tick detector', url: 'https://tick.edcd.io/', role: 'when each tick happens' },
  { name: 'Socket.IO', url: 'https://socket.io/', role: 'carries the tick updates' },
  { name: 'Spansh', url: 'https://spansh.co.uk/dumps', role: 'galaxy data to start a new installation from' },
  { name: 'Node.js', url: 'https://nodejs.org/', role: 'runs the listeners and the API' },
  { name: 'PostgreSQL', url: 'https://www.postgresql.org/', role: 'stores every record and its history' },
  { name: 'Redis', url: 'https://redis.io/', role: 'an optional cache for the API' },
  { name: 'Express', url: 'https://expressjs.com/', role: 'serves the API' },
  {
    name: 'Model Context Protocol',
    url: 'https://modelcontextprotocol.io/',
    role: 'the MCP server that gives AI assistants the API',
  },
  { name: 'Discord', url: 'https://discord.com/developers', role: 'logging in' },
  { name: 'Vue.js', url: 'https://vuejs.org/', role: 'the website' },
  { name: 'Vuetify', url: 'https://vuetifyjs.com/', role: 'the website’s components' },
  { name: 'Apache ECharts', url: 'https://echarts.apache.org/', role: 'the charts, on the website and as images' },
  { name: 'Material Design Icons', url: 'https://pictogrammers.com/library/mdi/', role: 'the icons (Apache 2.0)' },
  { name: 'Roboto', url: 'https://fonts.google.com/specimen/Roboto', role: 'the typeface (SIL Open Font License)' },
  { name: 'Bugsnag', url: 'https://www.bugsnag.com/open-source/', role: 'error reports, when switched on' },
]
</script>

<style scoped>
.tech-list {
  columns: 2 20rem;
  column-gap: 2rem;
  padding: 0;
  list-style: none;
}

.tech-list li {
  break-inside: avoid;
  margin-block-end: 0.5rem;
}
</style>
