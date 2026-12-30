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
  <v-container class="prose">
    <h1 class="text-headline-large mb-4">Guide</h1>
    <p class="text-body-large">How to find your way around Elite BGS.</p>

    <h2>Finding a system, faction or station</h2>
    <p>
      Open the <router-link :to="{ name: 'systems' }">systems</router-link>,
      <router-link :to="{ name: 'factions' }">factions</router-link> or
      <router-link :to="{ name: 'stations' }">stations</router-link> page and type in the search box. The list narrows
      as you type. Searches ignore case. One or two characters match the start of the name; from three characters the
      text can be anywhere in it, so <code>qa</code> and <code>wakana</code> both find Qa'wakana. Select a name to open
      its page. The search on the <router-link :to="{ name: 'home' }">home</router-link> page finds all three at once,
      showing the first few matches of each as you type.
    </p>
    <p>
      To find the stations and settlements a faction controls, choose the faction in the <code>Owned by</code> box on
      the stations page; it combines with the name search, so <code>port</code> there finds only that faction's ports. A
      faction's own page lists its stations too, with a link to that search.
    </p>
    <p>
      To copy a faction, system or station name, for the game's galaxy map or another site, point at the name (or move
      to it with the keyboard) and select the copy button that appears beside it. On a touch screen the button is always
      shown. The home page's monitored factions and systems have a <code>Copy name</code> button when opened.
    </p>

    <h2>Reading a system or faction page</h2>
    <p>
      A system's page shows its details, the factions present with their government, allegiance, influence and states,
      its stations and installations with their owners, and any conflicts. Installations (listening posts, relay
      stations and the like, which have no docking) are listed as they are seen in players' FSS scans or fought over in
      a conflict; the game reports an owner only in a conflict, so many show no owner yet. If you know who owns one,
      from a data link scan in the game, log in and use the pencil button beside its owner to choose one of the factions
      in the system. The table says whether a conflict or a commander reported each owner, and a conflict reported later
      replaces a commander's choice. A faction's page shows every system it is present in and the conflicts it is
      fighting. Its systems table says what the last tick did to the faction's influence in each system (<strong
        >Change at last tick</strong
      >, in percentage points); sort by it to see where the faction is rising or falling. A system nobody has visited
      since the tick says so. Select a column header to sort a table, and type in the filter box above it to narrow it
      down. The controlling faction of a system is marked with a crown. State chips show their kind by colour and icon
      (conflict, influence, economic, security, events and other), with a key above each table: select kinds in the key
      to show only the rows with states of each selected kind, such as Economic and Security together. Sort a state
      column to group the rows with the same states. An arrow shows whether a pending or recovering state is trending up
      or down. A line under each influence draws its course over the period chosen for the history charts below the
      table, ending with a dot at today's value; a flat line means no change in that time. Warnings beside the influence
      mark a faction close to Expansion (over 75%), a coup (over 60% without control of the system) or Retreat (under
      2.5%; not shown for a faction named after the system, which is native to it and can't be forced out), and, on a
      system's page, two factions above 7% within 2 points of each other, which can go into conflict if one crosses the
      other and at least one of them owns a station, port, settlement or installation there (the controlling faction
      always does). The conflict warning says whether a war or an election is likely, from the two governments' ethos.
      Each conflict card shows the asset each side owns and would lose, and what kind it is; a side with nothing at
      stake risks only influence. Type a warning, such as “conflict risk”, in the filter to list them. Each page shows
      when it was last updated, and whether that was since the last tick. A system's PowerPlay card shows the power that
      controls it and how (Exploited, Fortified or Stronghold), with its reinforcement and undermining this week, or,
      for an unoccupied system, how far each power is towards acquiring it. System pages link to the same place on EDSM,
      Inara and Spansh, station pages to Inara and Spansh (both by the game's own id), and faction pages to Inara, for
      more detail such as bodies and markets.
    </p>
    <p>
      A station's page shows its details, economies and services, then its latest <strong>market</strong>: each
      commodity with what the station asks when you buy (and its stock), what it pays when you sell (and its demand),
      and the galactic average price when the report gave one, with the goods illegal there. Type in the box above the
      table to find a commodity by name or category, and select a commodity to compare its prices across stations on the
      Markets page. Below the market are the modules its <strong>outfitting</strong> sells, by category, and the ships
      its <strong>shipyard</strong> sells; select a ship to see which other stations sell it. Each says when it was last
      reported, and is missing when nobody has reported it for 30 days.
    </p>
    <p>
      Open <strong>Expansion targets</strong> on a system's page to see where its controlling faction could go if it
      expands from there, and the most likely target. Expansion looks for a populated system within 20 light years along
      each axis that the faction isn't in. It prefers a system with fewer than 7 factions, then a full one (an
      invasion), and avoids systems the faction retreated from. If it finds nothing, it looks again out to 30 light
      years. Retreats are known only from when Elite BGS started tracking the faction.
    </p>
    <p>Pending and recovering states show their trend:</p>
    <ul>
      <li>trending down: the state is losing ground;</li>
      <li>no trend: the state is holding steady;</li>
      <li>trending up: the state is gaining ground.</li>
    </ul>
    <p>When several states are pending, the trends suggest which is likely to become active first.</p>

    <h2>History charts</h2>
    <p>
      Below the tables, a system's or faction's page charts its history over the last 7, 10 or 30 days, or between two
      dates you choose (<strong>Custom</strong>; type or pick them, in UTC): influence, state, active, pending and
      recovering states, and on a system's page happiness, one tab each. A very long period for a big faction can be too
      much to show at once; the page then asks for a shorter one. Point at or tap a line or bar to see its values. In
      the influence chart, select a name in the legend to hide or show its line. Under each chart, open the table to
      read the same data as text. With more than 10 systems or factions, the charts show the 10 with the highest
      influence at first; choose Top 25 or All to see more, and the tables always list every one. The time axis always
      spans the whole period. Each line starts with the last value recorded before the period, so a quiet system still
      shows where it stood (the status line says so); where there is none, it says when the records start if that is
      well into the period. Influence changes once a day, at the tick, so its table goes tick by tick: on a system's
      page, a row per tick with each faction's influence and its change (a tick with no update from the system is marked
      <strong>Not visited</strong>); on a faction's page, a row per system with its influence at the start, lowest,
      highest and latest, which opens to show that system's ticks. <strong>Download every change (CSV)</strong> saves
      every recorded change in the period for a spreadsheet. The tick page charts the time of day of each tick.
    </p>
    <p>
      Elite BGS records a faction only when its data changes, so a line runs on at the last value until the next change.
      Gaps in a line are times when the faction was not present.
    </p>

    <h2>Logging in</h2>
    <p>
      Everything on Elite BGS can be viewed without an account. Logging in lets you keep a list of factions and systems
      to monitor. Use the account button in the top bar. Elite BGS uses Discord to log in, since most of the player
      community is on Discord, and stores only your Discord ID, user name and avatar, with the factions and systems you
      monitor.
    </p>

    <h2>Monitoring factions and systems</h2>
    <p>
      When you are logged in, open a faction's or system's page and choose <code>Monitor faction</code> or
      <code>Monitor system</code>, or use the <code>Add a faction</code> and <code>Add a system</code> search boxes on
      the <router-link :to="{ name: 'home' }">home</router-link> page. Factions and systems are monitored separately.
    </p>
    <p>
      The home page lists everything you monitor, each with a one-line summary. Select one to see its full table and
      influence chart, open its page, or stop monitoring it. Your
      <router-link :to="{ name: 'profile-data' }">profile</router-link> lists them too, and is where you can delete your
      account. The Factions and Systems search pages link to the ones you monitor above the search box.
    </p>
    <p>
      Above that list, <strong>Since the last tick</strong> shows what has changed for what you monitor since the latest
      tick: influence moves, new pending states, wars and elections with the days each side has won, and the warnings a
      presence table would show (close to Expansion, a coup, Retreat or a conflict). A system only shows changes once a
      commander has visited it after the tick, so the summary says how many of your systems have been updated so far.
      The tick takes a few hours to reach every system, so a visit soon after it can still bring back the old values.
      Coup and conflict-risk warnings need every faction in the system, so they appear only for systems you monitor.
      Influence moves list the biggest fall first (unchanged systems are left out); the arrow button beside the heading
      puts the biggest rise first instead. Warnings also cover your squadron's factions (see Squadron planning below)
      wherever one is under 5% influence, has a Retreat pending or is in Retreat, with how many days the Retreat has
      lasted when its start is in the history. For an enemy faction they also flag every system where it is over 65%,
      has an Expansion pending or is expanding, so you can work to keep it from spreading. When four or more of a
      faction's systems share a warning, they collapse into one line linking to its page, except systems in Retreat and
      those over 65%, which always get a line each.
    </p>
    <p>
      A big faction can be present in hundreds of systems, few of which matter to you. Above a monitored faction's
      table, on the home page or the faction's page, <code>Choose systems</code> lets you hide the rest: untick the ones
      to hide, or use <code>Hide all</code> and tick the few to keep. Hidden systems are left out of that faction's
      tables, charts, conflicts and Since the last tick, and a system it expands into later shows until you hide it.
      <code>Show them</code> brings them back for a while without changing your choice. A system you monitor on its own
      still shows in full.
    </p>

    <h2>Squadron planning</h2>
    <p>
      A squadron isn't a faction: only the game's factions have influence in a system, so at the top of the
      <router-link :to="{ name: 'squadron' }">Squadron page</router-link> (in the account menu) choose the factions you
      back. Pick a primary faction and up to ten more that your squadron supports, and up to ten enemy factions it works
      against. A faction can only be on one side, and the factions you support are never given harmful suggestions.
    </p>
    <p>
      Below your choices, the page has a panel for each faction. It starts with what works in any system, then lists the
      faction's systems, most urgent first: a conflict to win, a Retreat to stop or to force, or a state to make use of.
      For an enemy faction, the advice uses the Law &amp; Disorder actions that lower influence, such as murder, failed
      missions, missions against it and trade at a loss, and warns when crime would push a system into Lockdown. A
      faction that owns no station can still be hurt by missions against it. Under each system, a button loads every
      faction there: for an enemy, it lists factions within 5 points that could be brought into a war or election with
      it, which locks its influence for the conflict; for a faction you support, those within 2 points that could start
      one. The advice follows the rules in the
      <a href="https://sinc.science/bgsguide.pdf" target="_blank" rel="noopener noreferrer">Complete BGS Guide</a>, in
      our own words, and is a guide rather than a promise: check what changed after each tick. Systems you hid for a
      faction you monitor are left out here too; <strong>Show them</strong> brings them back for now, and a hidden
      system that needs action now is still counted in the faction's summary.
    </p>

    <h2>PowerPlay lists</h2>
    <p>
      Choose the power you are pledged to in the game under <strong>Pledge to Power</strong> on your
      <router-link :to="{ name: 'profile-data' }">profile</router-link>, and the home page shows two buttons for it.
      <strong>Boom Acquisitions</strong> lists unoccupied systems the power could acquire: within 20 light years of one
      of its Fortified systems or 30 of one of its Strongholds, with the nearest of those, how far the power has got
      this week, and whether the system is contested. <strong>Boom Reinforcements</strong> lists the systems it
      controls, Exploited first, as they are the easiest to lose, then Fortified, then Strongholds, with this week's
      reinforcement and undermining.
    </p>
    <p>
      Both list only systems in a Boom: the controlling faction has Boom active and nothing else but Expansion or Civil
      Liberty. Trade and mining pay well there, which makes them good places to earn control points. Anyone can open the
      lists and choose another power at the top; the address keeps the power, so a list can be shared. PowerPlay changes
      every Thursday at 07:00 UTC and faction states at each tick, so each row says when both were last reported: check
      the system before you travel. To find where a commodity sells best, use the
      <router-link :to="{ name: 'markets' }">Markets</router-link> page.
    </p>

    <h2>Markets</h2>
    <p>
      The <router-link :to="{ name: 'markets' }">Markets</router-link> page compares what stations pay for a commodity,
      or ask for it. Choose the commodity, and whether you want to sell it (stations that buy it) or buy it (stations
      that sell it). <strong>Price comparison</strong> groups the markets by system security, government, station
      economy, the owner's states, station type, or colonised against original stations, and shows each group's prices
      as a box plot and a table: the box spans the middle half of the prices, the line in it is the median, and the
      whiskers reach the lowest and highest. Below it, the stations that trade the commodity are listed best price
      first, or nearest to a system you name, with the most stock or demand, or most recently reported.
    </p>
    <p>
      <strong>Filters</strong> narrow both to the markets you care about: a station economy (and, for colonised
      stations, how strong it is), the owner's states, government, security, station type, origin, population, and how
      recently the market was reported. The address keeps every choice, so a comparison can be shared. Each market is
      the latest a commander reported, with the owner's states and the system as they were then; prices move with the
      background simulation, so check the station before you fly there.
    </p>
    <p>
      Choose <strong>Sell it on a black market</strong> to find the stations with a
      <a href="#black-markets">black market</a> instead, with the same filters, nearest to a system you name, newest
      report first or nearest the arrival star. Leave the commodity empty to list them all. With a commodity, say
      whether the cargo is illegal at the station (only stations whose market reported it as illegal are listed, with
      its galactic average price as a guide) or stolen (any black market buys it). Each station lists the goods illegal
      there when its market report said so. No black market prices are shared through EDDN, so none are shown.
    </p>

    <h2>Outfitting and shipyards</h2>
    <p>
      The <router-link :to="{ name: 'outfitting' }">Outfitting</router-link> page finds where to buy modules and ships.
      Choose whether you are looking for modules or ships, then up to ten of them: only stations that sell every one
      count. <strong>Availability</strong> compares how many of the stations in each group sell them, by system security
      (low, medium, then high), government, station economy, the owner's states, station type, or colonised against
      original stations, as bars and a table. Below it, the stations selling them are listed nearest to a system you
      name, newest report first, or nearest the arrival star. The same filters as the Markets page narrow both, and the
      address keeps every choice. Each station's <a href="#outfitting">outfitting and shipyard</a> are the latest a
      commander reported, so a station nobody has visited lately may be missing.
    </p>

    <h2 id="terms">BGS terms</h2>
    <p>
      What the background simulation's terms mean on Elite BGS. Each field and column on the site has an information
      button beside its name that says what it shows, with a link here where there is more to say.
    </p>
    <template v-for="(entry, id) in GLOSSARY" :key="id">
      <h3 :id="id" tabindex="-1">{{ entry.term }}</h3>
      <p v-for="(paragraph, i) in entry.paragraphs" :key="i">{{ paragraph }}</p>
    </template>
    <h3 id="state-hints" tabindex="-1">Extending and ending states</h3>
    <p>
      Hovering over a state, or the State card on a system's page, shows these hints: what makes the state last longer
      or end sooner. Conflicts end when one side has won four days, or after seven.
    </p>
    <v-table density="compact" aria-label="How to extend or end each state" class="mb-4">
      <thead>
        <tr>
          <th scope="col">State</th>
          <th scope="col">Hints</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(hints, state) in STATE_HINTS" :key="state">
          <th scope="row">{{ names.name('state', state) }}</th>
          <td>
            <ul class="hint-list">
              <li v-for="hint in hints" :key="hint.label">
                <strong>{{ hint.label }}:</strong> {{ hint.text }}
              </li>
            </ul>
          </td>
        </tr>
      </tbody>
    </v-table>
    <p>
      For strategy, and the experiments behind these rules, see
      <a href="https://sinc.science/bgsguide.pdf" target="_blank" rel="noopener noreferrer"
        >The Complete Elite Dangerous Background Simulation Guide</a
      >
      by Cmdr Purrfect (PDF).
    </p>

    <h2>Where the data comes from</h2>
    <p>
      Elite BGS gets its data from
      <a href="https://github.com/EDCD/EDDN" target="_blank" rel="noopener noreferrer">EDDN</a>, the network that
      commanders' tools use to share what they see in game. A system is only updated when someone with such a tool
      visits it, so quiet systems can be days out of date. Check the <em>last updated</em> time on each page. The
      <router-link :to="{ name: 'tick' }">tick</router-link> page shows when the background simulation last updated. The
      tick time at the top of every page turns into a warning, with an alert icon, when there has been no tick for 24
      hours.
    </p>
    <p>
      The data is also available to your own tools through the
      <router-link :to="{ name: 'ebgs-api-overview' }">Elite BGS API</router-link>, and to AI assistants through its
      <router-link :to="{ name: 'ebgs-api-overview', hash: '#mcp' }">MCP server</router-link>.
    </p>
  </v-container>
</template>

<script setup lang="ts">
import { useHead } from '@unhead/vue'
import { GLOSSARY } from '@/glossary'
import { useGameNamesStore } from '@/stores/gameNames'
import { STATE_HINTS } from '@/utils/stateHints'

useHead({ title: 'Guide' })
const names = useGameNamesStore()
</script>

<style scoped>
.hint-list {
  padding: 0;
  margin: 0;
  list-style: none;
}
</style>
