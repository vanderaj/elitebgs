<!--
  - Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
  -
  - Licensed under the Apache License, Version 2.0 (the "License");
  - you may not use this file except in compliance with the License.
  - You may obtain a copy of the License at
  -
  - http://www.apache.org/licenses/LICENSE-2.0
  -
  - Unless required by applicable law or agreed to in writing, software
  - distributed under the License is distributed on an "AS IS" BASIS,
  - WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
  - See the License for the specific language governing permissions and
  - limitations under the License.
  -->

<template>
  <div>
    <ed-toolbar> </ed-toolbar>
    <v-main>
      <v-container fluid>
        <v-row>
          <v-col cols="12" lg="5" md="6">
            <v-img :src="require('@/assets/bgs-logo.svg')" alt="Elite BGS Logo" contain height="50vh" />
          </v-col>
          <v-col cols="12" lg="7" md="6">
            <h1 class="display-3">Elite BGS</h1>
            <p class="mt-6">
              A tool to track and manage the Background Simulation (BGS) of Elite Dangerous. Visualise influences and
              states using graphs and monitor factions and systems. Forget spreadsheets!
            </p>
            <v-btn class="mr-2" color="primary" :to="{ name: 'guide' }">Guide</v-btn>
            <v-btn color="primary" href="https://github.com/SayakMukhopadhyay/elitebgs" outlined target="_blank">
              Source
            </v-btn>
          </v-col>
        </v-row>
        <v-card class="my-5">
          <v-card-title>
            <span class="headline">For Commanders. By a Commander.</span>
          </v-card-title>
          <v-card-text>
            <v-row dense>
              <v-col class="d-flex justify-center flex-column" cols="12" lg="3" md="6">
                <v-icon size="128">show_chart</v-icon>
                <div class="text-center mt-2">
                  <h2 class="mb-2">Graphs</h2>
                  <div>Visualise influence in a dynamic graph that is automatically created and updated.</div>
                </div>
              </v-col>
              <v-col class="d-flex justify-center flex-column" cols="12" lg="3" md="6">
                <v-icon size="128" class="material-icons-outlined"> screen_search_desktop </v-icon>
                <div class="text-center mt-2">
                  <h2 class="mb-2">Monitor</h2>
                  <div>Monitor factions and systems in your dashboard.</div>
                </div>
              </v-col>
              <v-col class="d-flex justify-center flex-column" cols="12" lg="3" md="6">
                <v-icon size="128">compare_arrows</v-icon>
                <div class="text-center mt-2">
                  <h2 class="mb-2">Pending and Recovering States</h2>
                  <div>
                    Now you can even check the pending and recovering states of your faction and that too with the
                    current trend.
                  </div>
                </div>
              </v-col>
              <v-col class="d-flex justify-center flex-column" cols="12" lg="3" md="6">
                <v-icon size="128">alarm</v-icon>
                <div class="text-center mt-2">
                  <h2 class="mb-2">Tick</h2>
                  <div>Get the latest information about the BGS tick.</div>
                </div>
              </v-col>
            </v-row>
          </v-card-text>
        </v-card>
        <h2>Reach me at</h2>
        <v-row>
          <v-col cols="12" lg="3" md="6">
            <v-card class="pt-5 card-img" href="https://github.com/SayakMukhopadhyay">
              <v-img :src="require('@/assets/github-logo.svg')" alt="Github Logo" contain height="96" width="96" />
              <v-card-text> Github Profile </v-card-text>
            </v-card>
          </v-col>
          <v-col cols="12" lg="3" md="6">
            <v-card class="pt-5 card-img" href="https://discord.gg/0uwCh6R62aQ0eeAX">
              <v-img :src="require('@/assets/edcd-logo.svg')" alt="EDCD Logo" contain height="96" width="96" />
              <v-card-text> EDCD Discord Server </v-card-text>
            </v-card>
          </v-col>
          <v-col cols="12" lg="3" md="6">
            <v-card class="pt-5 card-img" href="https://forums.frontier.co.uk/member.php/136073-Garud">
              <v-img :src="require('@/assets/ed-logo.svg')" alt="Elite Dangerous Logo" contain height="96" width="96" />
              <v-card-text> Frontier Forums </v-card-text>
            </v-card>
          </v-col>
          <v-col cols="12" lg="3" md="6">
            <v-card class="pt-5 card-img" href="https://discord.gg/YksSXke">
              <v-img :src="require('@/assets/discord-logo.svg')" alt="Discord Logo" contain height="96" width="96" />
              <v-card-text> Elite Shots Discord Server </v-card-text>
            </v-card>
          </v-col>
        </v-row>
        <h2>Brought to you By</h2>
        <v-row justify="center">
          <v-col class="card-img" cols="12" lg="3" md="3" sm="12">
            <v-img :src="require('@/assets/garud-logo.svg')" alt="Garud Logo" contain height="96" width="96" />
            <h3>CMDR Garud</h3>
          </v-col>
          <v-col class="card-img" cols="12" lg="3" md="2" sm="12">
            <v-img :src="require('@/assets/ampersand.svg')" alt="Ampersand" contain height="96" width="96" />
          </v-col>
          <v-col cols="12" lg="3" md="3" sm="12">
            <a class="card-img" href="https://knightsofkarma.com" target="_blank">
              <v-img
                :src="require('@/assets/kok-logo.svg')"
                alt="Knights of Karma Logo"
                contain
                height="96"
                width="96"
              />
              <h3>Knights of Karma</h3>
            </a>
          </v-col>
        </v-row>
        <owner-info />
        <h2>
          <router-link :to="{ name: 'tandc' }">Terms and Conditions</router-link>
        </h2>
        <tandc-text />
        <h2>
          <router-link :to="{ name: 'disclaimer' }">Disclaimer</router-link>
        </h2>
        <disclaimer-text />
        <h2>
          <router-link :to="{ name: 'privacy-policy' }">Privacy Policy</router-link>
        </h2>
        <privacy-policy-text />
      </v-container>
      <v-footer>
        <v-row class="pt-4 pl-4">
          <h4>The site is powered by</h4>
        </v-row>
        <v-row style="width: 100%" justify="center">
          <!-- In the order a piece of BGS data meets them: from EDDN to the browser, then supporting services -->
          <v-col v-for="tech in poweredBy" :key="tech.name" class="d-flex justify-center" cols="6" sm="4" md="3" lg="2">
            <a class="tech-tile" :href="tech.url" target="_blank" rel="noopener noreferrer">
              <v-img :src="tech.logo" :alt="`${tech.name} logo`" contain height="48" width="120" />
              <span class="tech-name">{{ tech.name }}</span>
            </a>
          </v-col>
        </v-row>
        <div class="notice">
          <p>Elite BGS © 2021</p>
          <p>
            All product names, logos, and brands are property of their respective owners. All company, product and
            service names used in this website are for identification purposes only. Use of these names, logos, and
            brands does not imply endorsement or affiliation.
          </p>
        </div>
      </v-footer>
    </v-main>
  </div>
</template>

<script>
import Toolbar from '@/components/Toolbar'
import OwnerInfo from '@/components/about/OwnerInfo'
import TAndCText from '@/components/about/TAndCText'
import DisclaimerText from '@/components/about/DisclaimerText'
import PrivacyPolicyText from '@/components/about/PrivacyPolicyText'

export default {
  name: 'About',
  data() {
    return {
      poweredBy: [
        { name: 'EDDN', url: 'https://github.com/EDCD/EDDN', logo: require('@/assets/eddn-logo.svg') },
        { name: 'ZeroMQ', url: 'https://zeromq.org/', logo: require('@/assets/zeromq-logo.gif') },
        { name: 'Socket.IO', url: 'https://socket.io/', logo: require('@/assets/socketio-logo.svg') },
        { name: 'Node.js', url: 'https://nodejs.org/', logo: require('@/assets/nodejs-logo.svg') },
        { name: 'MongoDB', url: 'https://www.mongodb.com/', logo: require('@/assets/mongodb-logo.svg') },
        { name: 'Redis', url: 'https://redis.io/', logo: require('@/assets/redis-logo.svg') },
        { name: 'Express', url: 'https://expressjs.com/', logo: require('@/assets/express-logo.svg') },
        { name: 'Discord', url: 'https://discord.com/developers', logo: require('@/assets/discord-logo.svg') },
        { name: 'Vue.js', url: 'https://vuejs.org/', logo: require('@/assets/vuejs-logo.svg') },
        { name: 'Vuetify', url: 'https://vuetifyjs.com/', logo: require('@/assets/vuetify-logo.svg') },
        { name: 'Highcharts', url: 'https://www.highcharts.com/', logo: require('@/assets/highcharts-logo.svg') },
        { name: 'Sass', url: 'https://sass-lang.com/', logo: require('@/assets/sass-logo.svg') },
        { name: 'HTML5 and CSS3', url: 'https://www.w3.org/html/', logo: require('@/assets/html5-logo.svg') },
        { name: 'Bugsnag', url: 'https://www.bugsnag.com/open-source/', logo: require('@/assets/bugsnag-logo.svg') },
        { name: 'Cloudflare', url: 'https://www.cloudflare.com/', logo: require('@/assets/cloudflare-logo.svg') },
        { name: 'Hetzner', url: 'https://www.hetzner.com/', logo: require('@/assets/hetzner-logo.svg') }
      ]
    }
  },
  components: {
    'ed-toolbar': Toolbar,
    'owner-info': OwnerInfo,
    'tandc-text': TAndCText,
    'disclaimer-text': DisclaimerText,
    'privacy-policy-text': PrivacyPolicyText
  }
}
</script>

<style scoped>
.card-img {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.card-img .v-card__text {
  text-align: center;
}

/* Every technology logo gets the same box, on a light tile so dark logos read in the dark theme */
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
  text-decoration: none;
}

.tech-name {
  font-size: 0.8rem;
  color: #333;
}
</style>
