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

// Faction tools: find factions, one faction's standing in each of its systems, and its history.

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { factionSummary, historyPoint, percent, presence } from '../format.ts'
import { docsOf, type Faction } from '../api/client.ts'
import {
  addTool,
  InputError,
  limitInput,
  nameInput,
  pageInput,
  paging,
  storedValues,
  trimmed,
  window,
  windowInput,
  type ToolContext,
  type ToolDeps,
} from './common.ts'

const stateList = (what: string) =>
  z.array(z.string().max(50)).max(10).optional().describe(`${what}, by name (such as "Boom", "War", "Expansion").`)

const percentInput = (what: string) => z.number().min(0).max(100).optional().describe(`${what}, in percent (0–100).`)

/** The one faction with this exact name, or an InputError suggesting a search. */
async function oneFaction(deps: ToolDeps, name: string, query: Record<string, unknown> = {}): Promise<Faction> {
  const page = await deps.api.listFactions({ name: [name], ...query })
  const faction = docsOf<Faction>(page)[0]
  if (!faction) throw new InputError(`No faction is named "${name}". Use search_factions to find the exact name.`)
  return faction
}

export function registerFactionTools(server: McpServer, context: ToolContext): void {
  addTool(
    server,
    context,
    {
      name: 'search_factions',
      title: 'Search factions',
      description:
        "Find minor factions (the in-game factions whose influence the background simulation tracks) by name, allegiance, government, the system they are in, their states, or their influence in at least one system. Returns names, allegiance and government, 10 per page. Use get_faction for one faction's systems and states.",
      input: z.object({
        name: z
          .string()
          .trim()
          .max(100)
          .optional()
          .describe(
            'Part of the name: from 3 characters it matches anywhere in the name, shorter text matches the start.',
          ),
        allegiance: z
          .array(z.string().max(50))
          .max(5)
          .optional()
          .describe('Allegiances, such as "Federation" or "Independent".'),
        government: z
          .array(z.string().max(50))
          .max(5)
          .optional()
          .describe('Governments, such as "Democracy" or "Corporate".'),
        system: nameInput.optional().describe('Only factions present in this system (exact name).'),
        activeState: stateList('Only factions with one of these states active in at least one system'),
        pendingState: stateList('Only factions with one of these states pending in at least one system'),
        recoveringState: stateList('Only factions recovering from one of these states in at least one system'),
        influenceAbove: percentInput('Only factions with influence above this in at least one system'),
        influenceBelow: percentInput('Only factions with influence below this in at least one system'),
        page: pageInput,
      }),
    },
    async (args, { api, names }) => {
      const text = args.name ?? ''
      const governments = storedValues(names, 'government', args.government, 'government')
      const page = await api.listFactions({
        ...(text.length >= 3 ? { contains: text } : { beginsWith: text }),
        allegiance: storedValues(names, 'superpower', args.allegiance, 'allegiance'),
        // Factions store the government as a plain word: $government_democracy; is democracy
        government: governments?.map((g) => g.replace(/^\$government_(.*);$/, '$1')),
        system: args.system ? [args.system] : undefined,
        activeState: storedValues(names, 'state', args.activeState, 'state'),
        pendingState: storedValues(names, 'state', args.pendingState, 'state'),
        recoveringState: storedValues(names, 'state', args.recoveringState, 'state'),
        influenceGT: args.influenceAbove === undefined ? undefined : args.influenceAbove / 100,
        influenceLT: args.influenceBelow === undefined ? undefined : args.influenceBelow / 100,
        minimal: true,
        page: args.page,
      })
      const factions = docsOf<Faction>(page).map((f) => factionSummary(names, f))
      const { total, pages } = paging(page)
      return {
        summary: `${String(total)} factions match; page ${String(args.page)} of ${String(pages)}.`,
        data: { ...paging(page), factions },
      }
    },
  )

  addTool(
    server,
    context,
    {
      name: 'get_faction',
      title: 'Faction overview',
      description:
        "One minor faction by its exact name: allegiance, government, and its standing in each system it is in (influence, active, pending and recovering states, happiness, conflicts), highest influence first. Also counts its active states across all systems and lists every system where it is in a conflict. Influence is the faction's share of the system (all factions in a system add up to 100%); states change at the daily background simulation tick.",
      input: z.object({
        name: nameInput.describe("The faction's exact name (case does not matter)."),
        system: nameInput.optional().describe('Only its standing in this system.'),
        state: z
          .string()
          .max(50)
          .optional()
          .describe('Only systems where this state (such as "Boom") is active or pending.'),
        influenceBelow: percentInput('Only systems where its influence is below this'),
        influenceAbove: percentInput('Only systems where its influence is above this'),
        limit: limitInput(25, 200, 'systems'),
      }),
    },
    async (args, deps) => {
      const { names } = deps
      const faction = await oneFaction(deps, args.name)
      const all = faction.faction_presence ?? []
      const state = args.state === undefined ? undefined : storedValues(names, 'state', [args.state], 'state')?.[0]
      const wantedSystem = args.system?.toLowerCase()
      const matching = all
        .filter((p) => wantedSystem === undefined || p.system_name_lower === wantedSystem)
        .filter(
          (p) =>
            state === undefined ||
            p.active_states.some((s) => s.state === state) ||
            p.pending_states.some((s) => s.state === state),
        )
        .filter((p) => args.influenceBelow === undefined || p.influence * 100 < args.influenceBelow)
        .filter((p) => args.influenceAbove === undefined || p.influence * 100 > args.influenceAbove)
        .sort((a, b) => b.influence - a.influence)
      const { items, total, omitted } = trimmed(matching, args.limit)
      const activeStates: Record<string, number> = {}
      for (const p of all) {
        for (const s of p.active_states) {
          const label = names.label('state', s.state) ?? s.state
          activeStates[label] = (activeStates[label] ?? 0) + 1
        }
      }
      const inConflict = all
        .filter((p) => p.conflicts.length > 0)
        .map((p) => presence(names, p))
        .slice(0, 50)
      return {
        summary: `${faction.name} is in ${String(all.length)} systems; ${String(total)} match, showing ${String(items.length)}.`,
        data: {
          ...factionSummary(names, faction),
          systems: all.length,
          matching_systems: total,
          omitted_systems: omitted,
          active_states_by_system_count: activeStates,
          conflicts: inConflict.map(({ system, conflicts }) => ({ system, conflicts })),
          presence: items.map((p) => presence(names, p)),
        },
      }
    },
  )

  addTool(
    server,
    context,
    {
      name: 'get_faction_history',
      title: 'Faction influence history',
      description:
        "How a faction's influence and states changed over time, system by system, oldest first. Each series starts with the last value recorded before the window, so it shows the value at the window's start. An entry with `left: true` marks the faction leaving that system (retreat). Data is recorded whenever players visit, so busy systems have more points. For a faction in many systems, name a system or shorten the window if the API says there is too much history.",
      input: z.object({
        name: nameInput.describe("The faction's exact name."),
        system: nameInput.optional().describe('Only its history in this system.'),
        ...windowInput,
        limit: limitInput(10, 50, 'systems (highest current influence first)'),
      }),
    },
    async (args, deps) => {
      const { names } = deps
      const span = window(args)
      const faction = await oneFaction(deps, args.name, {
        ...span,
        carryForward: true,
        ...(args.system ? { system: [args.system], filterSystemInHistory: true } : {}),
      })
      const bySystem = new Map<string, NonNullable<Faction['history']>>()
      for (const entry of faction.history ?? []) {
        const list = bySystem.get(entry.system) ?? []
        list.push(entry)
        bySystem.set(entry.system, list)
      }
      const current = new Map((faction.faction_presence ?? []).map((p) => [p.system_name, p.influence]))
      const series = [...bySystem.entries()]
        .map(([system, entries]) => ({
          system,
          current_influence_percent: percent(current.get(system)),
          points: entries
            .sort((a, b) => Date.parse(a.updated_at) - Date.parse(b.updated_at))
            .slice(-200)
            .map((h) => historyPoint(names, h)),
        }))
        .sort((a, b) => (b.current_influence_percent ?? -1) - (a.current_influence_percent ?? -1))
      const { items, total, omitted } = trimmed(series, args.limit)
      return {
        summary: `History of ${faction.name} in ${String(total)} systems from ${new Date(span.timeMin).toISOString()} to ${new Date(span.timeMax).toISOString()}; showing ${String(items.length)}.`,
        data: {
          faction: faction.name,
          from: new Date(span.timeMin).toISOString(),
          to: new Date(span.timeMax).toISOString(),
          systems: total,
          omitted_systems: omitted,
          series: items,
        },
      }
    },
  )
}
