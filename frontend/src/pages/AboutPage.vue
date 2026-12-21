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
          Forget spreadsheets!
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
            <img :src="link.logo" alt="" width="96" height="96" class="link-logo" />
            <v-card-text class="text-center">{{ link.title }}</v-card-text>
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
      <!-- In the order a piece of BGS data meets them: from EDDN to the browser, then error reporting -->
      <ul class="tech-list">
        <li v-for="tech in POWERED_BY" :key="tech.name">
          <a class="tech-tile" :href="tech.url" target="_blank" rel="noopener noreferrer">
            <img :src="tech.logo" alt="" height="48" width="120" />
            <span class="tech-name">{{ tech.name }}</span>
          </a>
        </li>
      </ul>
      <div class="prose text-body-small mt-6">
        <p>Elite BGS © 2017-2026 Elite BGS Contributors and Cmdr Garud</p>
        <p>
          All product names, logos, and brands are property of their respective owners. All company, product and service
          names used in this website are for identification purposes only. Use of these names, logos, and brands does
          not imply endorsement or affiliation.
        </p>
      </div>
    </footer>
  </v-container>
</template>

<script setup lang="ts">
import { mdiAlarm, mdiChartLine, mdiCompareHorizontal, mdiHistory } from '@mdi/js'
import { useHead } from '@unhead/vue'
import logo from '@/assets/bgs-logo.svg'
import bugsnagLogo from '@/assets/logos/bugsnag-logo.svg'
import discordLogo from '@/assets/logos/discord-logo.svg'
import edcdLogo from '@/assets/logos/edcd-logo.svg'
import eddnLogo from '@/assets/logos/eddn-logo.svg'
import expressLogo from '@/assets/logos/express-logo.svg'
import garudLogo from '@/assets/logos/garud-logo.svg'
import githubLogo from '@/assets/logos/github-logo.svg'
import html5Logo from '@/assets/logos/html5-logo.svg'
import postgresqlLogo from '@/assets/logos/postgresql-logo.svg'
import nodejsLogo from '@/assets/logos/nodejs-logo.svg'
import redisLogo from '@/assets/logos/redis-logo.svg'
import socketioLogo from '@/assets/logos/socketio-logo.svg'
import vuejsLogo from '@/assets/logos/vuejs-logo.svg'
import vuetifyLogo from '@/assets/logos/vuetify-logo.svg'
import zeromqLogo from '@/assets/logos/zeromq-logo.gif'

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

const LINKS = [
  { title: 'EDCD Discord server', url: 'https://discord.gg/0uwCh6R62aQ0eeAX', logo: edcdLogo },
  { title: 'Source code and issues on GitHub', url: SOURCE, logo: githubLogo },
]

const POWERED_BY = [
  { name: 'EDDN', url: 'https://github.com/EDCD/EDDN', logo: eddnLogo },
  { name: 'ZeroMQ', url: 'https://zeromq.org/', logo: zeromqLogo },
  { name: 'Socket.IO', url: 'https://socket.io/', logo: socketioLogo },
  { name: 'Node.js', url: 'https://nodejs.org/', logo: nodejsLogo },
  { name: 'PostgreSQL', url: 'https://www.postgresql.org/', logo: postgresqlLogo },
  { name: 'Redis', url: 'https://redis.io/', logo: redisLogo },
  { name: 'Express', url: 'https://expressjs.com/', logo: expressLogo },
  { name: 'Discord', url: 'https://discord.com/developers', logo: discordLogo },
  { name: 'Vue.js', url: 'https://vuejs.org/', logo: vuejsLogo },
  { name: 'Vuetify', url: 'https://vuetifyjs.com/', logo: vuetifyLogo },
  { name: 'HTML5 and CSS3', url: 'https://www.w3.org/html/', logo: html5Logo },
  { name: 'Bugsnag', url: 'https://www.bugsnag.com/open-source/', logo: bugsnagLogo },
]
</script>

<style scoped>
.tech-list {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 16px;
  padding: 0;
  list-style: none;
}

/* The contact logos are dark: give them a light tile, as the technology logos have */
.link-logo {
  padding: 8px;
  border-radius: 8px;
  background: #fff;
  object-fit: contain;
}

/* Every logo gets the same box, on a light tile so dark logos read in the dark theme */
.tech-tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 160px;
  height: 104px;
  padding: 12px;
  border-radius: 8px;
  background: #fff;
  color: #333;
  text-decoration: none;
}

.tech-tile img {
  object-fit: contain;
}

.tech-name {
  font-size: 0.8rem;
}
</style>
