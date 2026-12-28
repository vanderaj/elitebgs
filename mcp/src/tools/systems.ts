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

// System tools: find systems, one system's factions, conflicts and PowerPlay, and its history.

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { docsOf, type System } from '../api/client.ts'
import {
  historyPoint,
  percent,
  powerplay,
  standing,
  systemConflicts,
  systemHistoryPoint,
  systemSummary,
} from '../format.ts'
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

const names5 = (what: string) => z.array(z.string().max(50)).max(5).optional().describe(what)

/** The one system with this exact name, or an InputError suggesting a search. */
async function oneSystem(deps: ToolDeps, name: string, query: Record<string, unknown>): Promise<System> {
  const system = docsOf<System>(await deps.api.listSystems({ name: [name], ...query }))[0]
  if (!system)
    throw new InputError(`No populated system is named "${name}". Use search_systems to find the exact name.`)
  return system
}

export function registerSystemTools(server: McpServer, context: ToolContext): void {
  addTool(
    server,
    context,
    {
      name: 'search_systems',
      title: 'Search systems',
      description:
        "Find populated star systems by name, allegiance, government, security, economy, the factions present or in control, faction states, or distance from another system. Returns each system's summary (population, controlling faction, economy, security), 10 per page. Use get_system for a system's factions and conflicts.",
      input: z.object({
        name: z
          .string()
          .trim()
          .max(100)
          .optional()
          .describe(
            'Part of the name: from 3 characters it matches anywhere in the name, shorter text matches the start.',
          ),
        allegiance: names5('Allegiances of the system, such as "Empire" or "Independent".'),
        government: names5('Governments of the system, such as "Democracy" or "Criminal".'),
        security: names5('Security levels, such as "High", "Low" or "Anarchy".'),
        economy: names5('Primary economies, such as "Industrial" or "Agriculture".'),
        faction: nameInput.optional().describe('Only systems where this faction (exact name) is present.'),
        controlledBy: nameInput.optional().describe('Only systems this faction (exact name) controls.'),
        activeState: names5('Only systems where at least one faction has one of these states active, such as "War".'),
        pendingState: names5('Only systems where at least one faction has one of these states pending.'),
        near: nameInput.optional().describe('Only systems near this system (exact name).'),
        distance: z
          .number()
          .positive()
          .max(30)
          .default(20)
          .describe('With `near`: the distance in light years (at most 30).'),
        page: pageInput,
      }),
    },
    async (args, { api, names }) => {
      const text = args.name ?? ''
      const faction = args.controlledBy ?? args.faction
      const page = await api.listSystems({
        ...(text.length >= 3 ? { contains: text } : { beginsWith: text }),
        allegiance: storedValues(names, 'superpower', args.allegiance, 'allegiance'),
        government: storedValues(names, 'government', args.government, 'government'),
        security: storedValues(names, 'security', args.security, 'security level'),
        primaryEconomy: storedValues(names, 'economy', args.economy, 'economy'),
        faction: faction ? [faction] : undefined,
        factionControl: args.controlledBy ? true : undefined,
        activeState: storedValues(names, 'state', args.activeState, 'state'),
        pendingState: storedValues(names, 'state', args.pendingState, 'state'),
        ...(args.near ? { referenceSystem: args.near, referenceDistance: args.distance, sphere: true } : {}),
        minimal: true,
        page: args.page,
      })
      const systems = docsOf<System>(page).map((s) => systemSummary(names, s))
      const { total, pages } = paging(page)
      return {
        summary: `${String(total)} systems match; page ${String(args.page)} of ${String(pages)}.`,
        data: { ...paging(page), systems },
      }
    },
  )

  addTool(
    server,
    context,
    {
      name: 'get_system',
      title: 'System overview',
      description:
        'One populated system by its exact name: population, allegiance, government, security, economies, controlling faction, each faction present with its influence (percent of the system, all add up to 100%), states, happiness and the number of assets (stations, settlements, installations) it owns, current conflicts (wars, civil wars, elections) with days won, and PowerPlay values for the current week.',
      input: z.object({ name: nameInput.describe("The system's exact name (case does not matter).") }),
    },
    async (args, deps) => {
      const { names } = deps
      const system = await oneSystem(deps, args.name, { factionDetails: true })
      const factions = (system.factions ?? [])
        .map((f) => {
          const p = f.faction_details?.faction_presence
          return {
            name: f.name,
            allegiance: names.label('superpower', f.faction_details?.allegiance),
            government: f.faction_details && names.label('government', `$government_${f.faction_details.government};`),
            assets: f.assets,
            ...(p ? { ...standing(names, p), updated_at: p.updated_at } : {}),
          }
        })
        .sort((a, b) => (b.influence_percent ?? -1) - (a.influence_percent ?? -1))
      return {
        summary: `${system.name}: ${String(factions.length)} factions, controlled by ${system.controlling_minor_faction_cased || 'no faction'}.`,
        data: {
          ...systemSummary(names, system),
          factions,
          conflicts: systemConflicts(names, system.conflicts ?? []),
          powerplay: powerplay(system),
        },
      }
    },
  )

  addTool(
    server,
    context,
    {
      name: 'get_system_history',
      title: 'System influence history',
      description:
        'How the influence and states of each faction in a system changed over time, oldest first, plus changes of control and conflicts. Each series starts with the last value recorded before the window. An entry with `left: true` marks a faction leaving the system.',
      input: z.object({
        name: nameInput.describe("The system's exact name."),
        ...windowInput,
        limit: limitInput(10, 20, 'factions (highest current influence first)'),
      }),
    },
    async (args, deps) => {
      const { names } = deps
      const span = window(args)
      const system = await oneSystem(deps, args.name, { ...span, carryForward: true, factionHistory: true })
      const byFaction = new Map<string, NonNullable<System['faction_history']>>()
      for (const entry of system.faction_history ?? []) {
        const list = byFaction.get(entry.faction_name) ?? []
        list.push(entry)
        byFaction.set(entry.faction_name, list)
      }
      const series = [...byFaction.entries()]
        .map(([faction, entries]) => {
          const points = entries
            .sort((a, b) => Date.parse(a.updated_at) - Date.parse(b.updated_at))
            .slice(-200)
            .map((h) => historyPoint(names, h))
          const last = entries.at(-1)
          return { faction, latest_influence_percent: last?.left ? 0 : percent(last?.influence), points }
        })
        .sort((a, b) => (b.latest_influence_percent ?? -1) - (a.latest_influence_percent ?? -1))
      const { items, total, omitted } = trimmed(series, args.limit)
      const changes = (system.history ?? [])
        .sort((a, b) => Date.parse(a.updated_at) - Date.parse(b.updated_at))
        .slice(-100)
        .map((h) => systemHistoryPoint(names, h))
      return {
        summary: `History of ${system.name} from ${new Date(span.timeMin).toISOString()} to ${new Date(span.timeMax).toISOString()}: ${String(total)} factions, showing ${String(items.length)}.`,
        data: {
          system: system.name,
          from: new Date(span.timeMin).toISOString(),
          to: new Date(span.timeMax).toISOString(),
          factions: total,
          omitted_factions: omitted,
          series: items,
          system_changes: changes,
        },
      }
    },
  )
}
