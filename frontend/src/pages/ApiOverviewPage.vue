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
    <h1 class="text-headline-large mb-4">Elite BGS API</h1>
    <p class="text-body-large">
      For ultimate immersion and BGS control, you need not only the latest data but also its history. The Elite BGS API
      stores information that changes regularly in a historical format, so you can always look up the events that led to
      the current civil war, for instance.
    </p>

    <h2>Access</h2>
    <p>
      The API is read-only and needs no key. Send GET requests from a server or straight from a browser (any origin may
      call it). Each IP address may make a limited number of requests per minute: the <code>RateLimit</code> and
      <code>RateLimit-Policy</code> response headers show how many are left, and a 429 response says how long to wait.
    </p>

    <h2>Endpoints</h2>
    <dl>
      <template v-for="endpoint in ENDPOINTS" :key="endpoint.title">
        <dt class="font-weight-bold">{{ endpoint.title }}</dt>
        <dd class="mb-3">
          <code>{{ siteUrl }}{{ endpoint.path }}</code>
        </dd>
      </template>
    </dl>

    <h2>How to use it</h2>
    <ul>
      <li>
        Factions, systems and stations need at least one filter, such as <code>name</code>. Results come 10 per page, or
        25 or 50 with <code>limit</code>; ask for more with <code>page</code>. Stations can be sorted with
        <code>sort</code> (name, type, owner or distance) and <code>order</code>.
      </li>
      <li>Name filters ignore case. Repeat a filter (<code>name=a&amp;name=b</code>) to match any of its values.</li>
      <li>
        Add <code>timeMin</code> and <code>timeMax</code> (milliseconds since 1970) to get a history of changes, or
        <code>count</code> for the latest few entries. Add <code>carryForward=true</code> to a time window to start each
        history with the last entry recorded before it, so the value at the window's start is known.
      </li>
      <li>A parameter with an invalid value gets a 400 response that names it.</li>
      <li>
        <code>/api/ebgs/v6/health</code> says whether each service is up, and when the last EDDN message and tick
        arrived, so you can tell whether the data is current.
      </li>
    </ul>
    <p>
      Every endpoint, parameter and field is described in the
      <a :href="sitePath('/api/ebgs/v6/docs/')" target="_blank" rel="noopener noreferrer">API reference</a>, generated
      from the
      <a :href="sitePath('/api/ebgs/v6/openapi.json')" target="_blank" rel="noopener noreferrer"
        >OpenAPI 3.1 specification</a
      >. Download the specification to generate a client in your language.
    </p>

    <h2 id="mcp">Use it from an AI assistant (MCP)</h2>
    <p>
      The same data is available to AI assistants through a
      <a href="https://modelcontextprotocol.io" target="_blank" rel="noopener noreferrer">Model Context Protocol</a>
      (MCP) server, so you can ask questions about the BGS in plain language. It is read-only, needs no key or account,
      and reads the API above, so the same per-IP limit applies, plus a limit of its own on requests per minute. Add it
      to any assistant that supports remote MCP servers (Streamable HTTP) with this address:
    </p>
    <p>
      <code>{{ siteUrl }}/mcp</code>
    </p>
    <p>
      In Claude, add it as a custom connector. In Claude Code, run
      <code>claude mcp add --transport http elitebgs {{ siteUrl }}/mcp</code>.
    </p>
    <p>Its tools:</p>
    <dl>
      <template v-for="tool in MCP_TOOLS" :key="tool.name">
        <dt>
          <code>{{ tool.name }}</code>
        </dt>
        <dd class="mb-2">{{ tool.text }}</dd>
      </template>
    </dl>
    <p>Questions it can answer, for example:</p>
    <ul>
      <li>How is Mother Gaia doing? Is it close to retreating anywhere?</li>
      <li>Which factions in Sol gained the most influence this week?</li>
      <li>Is anyone at war with my faction, and what's at stake?</li>
      <li>Where would my faction expand to from its home system?</li>
      <li>Which systems in a Boom could my power acquire this week?</li>
    </ul>
    <p>
      The assistant only knows what players have reported through EDDN, and it has no access to your account, so tell it
      which factions you support.
    </p>

    <h2>Versions</h2>
    <p>
      This is version 6 of the API. Its full version, such as <code>6.1.0</code>, is in the
      <code>API-Version</code> header of every response. Fixes and additions (new endpoints, parameters or fields) keep
      the <code>/v6</code>
      path, so ignore fields you don't know. A change that would break existing clients gets a new path. Version 5, the
      original Elite BGS API, is no longer served. The
      <a
        href="https://github.com/vanderaj/elitebgs/blob/master/openapi/CHANGELOG.md"
        target="_blank"
        rel="noopener noreferrer"
        >changelog</a
      >
      lists what changed.
    </p>
  </v-container>
</template>

<script setup lang="ts">
import { useHead } from '@unhead/vue'
import { sitePath } from '@/api/base'

useHead({ title: 'Elite BGS API' })

// The API is served by the same site as this page, under the same base path
const siteUrl = `${globalThis.location?.origin ?? ''}${sitePath('')}`

const MCP_TOOLS = [
  { name: 'search_factions', text: 'Find factions by name, allegiance, government, system, state or influence.' },
  {
    name: 'get_faction',
    text: "One faction's influence, states and conflicts in each of its systems, with its states counted across them.",
  },
  { name: 'get_faction_history', text: "How a faction's influence and states changed, system by system." },
  {
    name: 'search_systems',
    text: 'Find systems by name, allegiance, government, security, economy, factions, states or distance from another.',
  },
  { name: 'get_system', text: "One system's factions, conflicts and PowerPlay values." },
  { name: 'get_system_history', text: "How the factions' influence and states in a system changed." },
  { name: 'search_stations', text: 'Find stations by name, system, faction, type or economy, with their services.' },
  { name: 'list_installations', text: 'Installations in a system or controlled by a faction.' },
  { name: 'get_ticks', text: 'When the latest background simulation tick happened, or the ticks in a period.' },
  { name: 'get_expansion_targets', text: 'Where a faction in Expansion could go from a system, and the likeliest.' },
  { name: 'get_powerplay_booms', text: 'Systems in a Boom a power could acquire, or its own it could reinforce.' },
  { name: 'get_service_health', text: 'Whether the Elite BGS services are up, and when data last arrived.' },
  {
    name: 'get_market_stats',
    text: "A commodity's prices and quantities compared by security, government, economy, owner state or station type.",
  },
  { name: 'find_markets', text: 'The best stations to sell or buy a commodity, optionally near a system.' },
  { name: 'list_commodities', text: 'The commodities station markets trade, by category.' },
  {
    name: 'find_black_markets',
    text: 'Stations with a black market, optionally where a commodity is illegal and near a system.',
  },
  { name: 'find_outfitting', text: 'Stations selling one or more modules, optionally near a system.' },
  {
    name: 'get_outfitting_stats',
    text: 'How many stations sell a module, compared by security, government, economy, owner state or station type.',
  },
  { name: 'list_modules', text: 'The modules outfitting sells, by name, category, class and rating.' },
  { name: 'find_shipyards', text: 'Stations selling one or more ships, optionally near a system.' },
  { name: 'get_shipyard_stats', text: 'How many shipyards sell a ship, compared the same way.' },
  { name: 'list_ships', text: 'The ships shipyards sell.' },
  { name: 'get_station_equipment', text: 'The modules and ships one station sold when last reported.' },
  { name: 'get_station_market', text: 'One station’s market: what it sells and buys, and what is illegal there.' },
]

const ENDPOINTS = [
  { title: 'Factions', path: '/api/ebgs/v6/factions?<params>' },
  { title: 'Systems', path: '/api/ebgs/v6/systems?<params>' },
  { title: 'Stations', path: '/api/ebgs/v6/stations?<params>' },
  { title: 'Installations', path: '/api/ebgs/v6/installations?system=<system>' },
  { title: 'Ticks', path: '/api/ebgs/v6/ticks?<params>' },
  { title: 'Expansion targets', path: '/api/ebgs/v6/expansion-targets?system=<system>' },
  { title: 'PowerPlay Boom acquisitions', path: '/api/ebgs/v6/powerplay/boom-acquisitions?power=<power>' },
  { title: 'PowerPlay Boom reinforcements', path: '/api/ebgs/v6/powerplay/boom-reinforcements?power=<power>' },
  { title: 'Market statistics', path: '/api/ebgs/v6/markets/stats?commodity=<commodity>&groupBy=<group>' },
  { title: 'Markets for a commodity', path: '/api/ebgs/v6/markets?commodity=<commodity>&<params>' },
  { title: 'Commodities', path: '/api/ebgs/v6/markets/commodities' },
  { title: 'Black markets', path: '/api/ebgs/v6/markets/black-markets?illegal=<commodity>&<params>' },
  { title: "A station's market", path: '/api/ebgs/v6/markets/station?id=<station id>' },
  { title: 'Stations selling modules', path: '/api/ebgs/v6/outfitting?module=<symbol>&<params>' },
  { title: 'Outfitting statistics', path: '/api/ebgs/v6/outfitting/stats?module=<symbol>&groupBy=<group>' },
  { title: 'Modules', path: '/api/ebgs/v6/outfitting/modules' },
  { title: "A station's outfitting", path: '/api/ebgs/v6/outfitting/station?id=<station id>' },
  { title: 'Stations selling ships', path: '/api/ebgs/v6/shipyards?ship=<symbol>&<params>' },
  { title: 'Shipyard statistics', path: '/api/ebgs/v6/shipyards/stats?ship=<symbol>&groupBy=<group>' },
  { title: 'Ships', path: '/api/ebgs/v6/shipyards/ships' },
  { title: "A station's shipyard", path: '/api/ebgs/v6/shipyards/station?id=<station id>' },
  { title: 'Display names for game values', path: '/api/ingameids/all' },
  {
    title: 'Chart images (PNG, or SVG with format=svg)',
    path: '/api/chartgenerator/factions/influence?name=<faction>',
  },
]
</script>
