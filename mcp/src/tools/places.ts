/*
 * Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// Tools for what is in a system (stations, installations) and for the BGS around it: ticks,
// expansion targets and PowerPlay systems in a Boom.

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { docsOf, type Installation, type Power, type Station } from '../api/client.ts'
import { installation, percent, station } from '../format.ts'
import {
  addTool,
  limitInput,
  nameInput,
  pageInput,
  paging,
  storedValues,
  trimmed,
  window,
  windowInput,
  type ToolContext,
} from './common.ts'

/** The powers, as the spec lists them (a test checks this against the spec). */
export const POWERS = [
  'A. Lavigny-Duval',
  'Aisling Duval',
  'Archon Delaine',
  'Denton Patreus',
  'Edmund Mahon',
  'Felicia Winters',
  'Jerome Archer',
  'Li Yong-Rui',
  'Nakato Kaine',
  'Pranav Antal',
  'Yuri Grom',
  'Zemina Torval',
] as const satisfies readonly Power[]

export function registerPlaceTools(server: McpServer, context: ToolContext): void {
  addTool(
    server,
    context,
    {
      name: 'search_stations',
      title: 'Search stations',
      description:
        "Find stations, outposts, planetary ports and settlements by name, system, controlling faction, type or economy. Returns each one's type, distance from the star, controlling faction, economy and services (such as shipyard, outfitting, blackmarket), 10 per page. Owning stations and settlements matters in the BGS: a conflict can only start between factions when at least one owns an asset in the system.",
      input: z
        .object({
          name: z
            .string()
            .trim()
            .max(100)
            .optional()
            .describe(
              'Part of the name: from 3 characters it matches anywhere in the name, shorter text matches the start.',
            ),
          system: nameInput.optional().describe('Only stations in this system (exact name).'),
          faction: nameInput.optional().describe('Only stations this faction (exact name) controls.'),
          type: z
            .array(z.string().max(50))
            .max(5)
            .optional()
            .describe('Station types, such as "Coriolis Starport", "Outpost" or "Planetary Port".'),
          economy: z.array(z.string().max(50)).max(5).optional().describe('Economies, such as "Refinery".'),
          page: pageInput,
        })
        .refine((a) => Boolean(a.name ?? a.system ?? a.faction), {
          error: 'Give a name, a system or a faction.',
        }),
    },
    async (args, { api, names }) => {
      const text = args.name ?? ''
      const page = await api.listStations({
        ...(text.length >= 3 ? { contains: text } : text ? { beginsWith: text } : {}),
        system: args.system ? [args.system] : undefined,
        faction: args.faction ? [args.faction] : undefined,
        type: storedValues(names, 'station', args.type, 'station type'),
        economy: storedValues(names, 'economy', args.economy, 'economy'),
        page: args.page,
      })
      const stations = docsOf<Station>(page).map((s) => station(names, s))
      const { total, pages } = paging(page)
      return {
        summary: `${String(total)} stations match; page ${String(args.page)} of ${String(pages)}.`,
        data: { ...paging(page), stations },
      }
    },
  )

  addTool(
    server,
    context,
    {
      name: 'list_installations',
      title: 'List installations',
      description:
        "Installations in a system, or those a faction controls: orbital structures that cannot be docked at (such as satellites and communication relays), often the asset at stake in a conflict. Only those players' ships have reported are known. An owner comes from a conflict over it or from a commander on the Elite BGS website (owner_reported_by), whichever reported last.",
      input: z
        .object({
          system: nameInput.optional().describe('Installations in this system (exact name).'),
          faction: nameInput.optional().describe('Installations this faction (exact name) controls.'),
          page: pageInput,
        })
        .refine((a) => Boolean(a.system ?? a.faction), { error: 'Give a system or a faction.' }),
    },
    async (args, { api }) => {
      const page = await api.listInstallations({
        system: args.system ? [args.system] : undefined,
        faction: args.faction ? [args.faction] : undefined,
        page: args.page,
      })
      const installations = docsOf<Installation>(page).map(installation)
      const { total, pages } = paging(page)
      return {
        summary: `${String(total)} installations; page ${String(args.page)} of ${String(pages)}.`,
        data: { ...paging(page), installations },
      }
    },
  )

  addTool(
    server,
    context,
    {
      name: 'get_service_health',
      title: 'Elite BGS service status',
      description:
        'Whether the Elite BGS services are up (the API, the EDDN listener that records game data, the tick listener, the Discord bot and this MCP server), and when the last EDDN message and tick arrived. Use it to tell whether the data is current: if no EDDN message has arrived for a while, recent changes in the game may be missing.',
      input: z.object({}),
    },
    async (_args, { api }) => {
      const health = await api.getHealth()
      const down = health.services.filter((s) => s.status !== 'up' && s.status !== 'not-configured')
      return {
        summary:
          health.status === 'up'
            ? `All services are up. Last EDDN message: ${health.lastEddnMessageAt ?? 'none'}; last tick: ${health.lastTickAt ?? 'none'}.`
            : `Not all services are up: ${down.map((s) => `${s.name} is ${s.status}`).join(', ')}.`,
        data: health,
      }
    },
  )

  addTool(
    server,
    context,
    {
      name: 'get_ticks',
      title: 'Background simulation ticks',
      description:
        'When the background simulation tick happened: the daily update in which influence and states change. With no arguments, the latest tick; with `days`, every tick in that window, newest first. Data recorded after the latest tick reflects it; data recorded before does not.',
      input: z.object({
        days: z
          .number()
          .int()
          .min(1)
          .max(30)
          .optional()
          .describe(
            'Give every tick in this many days, ending at `until` (at most 30). Leave out for the latest tick.',
          ),
        until: windowInput.until,
      }),
    },
    async (args, { api }) => {
      const ticks = await api.listTicks(args.days === undefined ? {} : window({ days: args.days, until: args.until }))
      const times = ticks.map((t) => t.time)
      return {
        summary: times.length ? `Latest tick in the answer: ${times[0] ?? ''}.` : 'No ticks in that window.',
        data: { ticks: times },
      }
    },
  )

  addTool(
    server,
    context,
    {
      name: 'get_expansion_targets',
      title: 'Expansion targets',
      description:
        'Where a faction in Expansion from a system could go, nearest first, and the most likely target. Expansion looks in a cube 20 ly on each side of the system, then out to 30 ly; it prefers a system with fewer than 7 factions the faction never retreated from, then a 7-faction system (an invasion, which starts a conflict), then systems it retreated from. Retreats are known only from when Elite BGS began tracking the faction.',
      input: z.object({
        system: nameInput.describe('The system the faction expands from (exact name).'),
        faction: nameInput
          .optional()
          .describe("The expanding faction (exact name); default: the system's controlling faction."),
        limit: limitInput(10, 50, 'targets'),
      }),
    },
    async (args, { api }) => {
      const answer = await api.listExpansionTargets({
        system: args.system,
        faction: args.faction,
      })
      const targets = answer.targets.map((t) => ({
        system: t.name,
        distance_ly: t.distance,
        factions: t.factions,
        population: t.population,
        controlling_faction: t.controlling_minor_faction,
        invasion: t.invasion,
        retreated_from_before: t.retreated,
        beyond_20_ly: t.extended,
      }))
      const { items, total, omitted } = trimmed(targets, args.limit)
      return {
        summary: answer.likely
          ? `Most likely target for ${answer.faction.name} from ${answer.system.name}: ${answer.likely.name} (${String(answer.likely.distance)} ly).`
          : `No expansion target found from ${answer.system.name}.`,
        data: {
          system: answer.system.name,
          faction: answer.faction.name,
          likely: answer.likely?.name,
          targets: items,
          total_targets: total,
          omitted_targets: omitted,
        },
      }
    },
  )

  addTool(
    server,
    context,
    {
      name: 'get_powerplay_booms',
      title: 'PowerPlay systems in a Boom',
      description:
        "PowerPlay systems in a Boom for one power: trade and mining pay well there, which makes them good places to earn control points. `acquisitions`: unoccupied systems within reach of its Fortified (20 ly) or Stronghold (30 ly) systems, with each power's progress; `reinforcements`: its own Exploited, Fortified and Stronghold systems. PowerPlay values change weekly (Thursday 07:00 UTC).",
      input: z.object({
        power: z.enum(POWERS).describe('The power.'),
        kind: z.enum(['acquisitions', 'reinforcements']).describe('Systems to acquire, or own systems to reinforce.'),
        limit: limitInput(20, 100, 'systems'),
      }),
    },
    async (args, { api, names }) => {
      if (args.kind === 'acquisitions') {
        const answer = await api.listBoomAcquisitions({ power: args.power })
        const systems = answer.systems.map((s) => ({
          system: s.name,
          controlling_faction: s.controlling_faction.name,
          influence_percent: percent(s.influence),
          active_states: s.active_states.map((a) => names.label('state', a.state) ?? a.state),
          nearest_supporting_system: {
            system: s.supporting.name,
            powerplay_state: s.supporting.state,
            distance_ly: s.supporting.distance,
          },
          progress_percent: percent(s.progress),
          contested: s.contested,
          conflict_progress: s.conflict_progress.map((c) => ({
            power: c.power,
            progress_percent: percent(c.progress),
          })),
        }))
        const { items, total, omitted } = trimmed(systems, args.limit)
        return {
          summary: `${String(total)} Boom systems ${args.power} could acquire this week.`,
          data: { power: answer.power, cycle_start: answer.cycleStart, total, omitted, systems: items },
        }
      }
      const answer = await api.listBoomReinforcements({ power: args.power })
      const systems = answer.systems.map((s) => ({
        system: s.name,
        powerplay_state: s.state,
        controlling_faction: s.controlling_faction.name,
        influence_percent: percent(s.influence),
        active_states: s.active_states.map((a) => names.label('state', a.state) ?? a.state),
        control_progress_percent: percent(s.control_progress),
        reinforcement: s.reinforcement,
        undermining: s.undermining,
      }))
      const { items, total, omitted } = trimmed(systems, args.limit)
      return {
        summary: `${String(total)} of ${args.power}'s systems are in a Boom.`,
        data: { power: answer.power, cycle_start: answer.cycleStart, total, omitted, systems: items },
      }
    },
  )
}
