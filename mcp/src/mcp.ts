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

// The MCP server itself: one McpServer per HTTP request (the 2026-07-28 protocol is stateless),
// or one per stdio connection, with every tool and the reference resource.

import { McpServer, type McpRequestContext } from '@modelcontextprotocol/server'
import type { Logger } from '@elitebgs/service'

import { createApi } from './api/client.ts'
import { cachedNames, type NameKind } from './names.ts'
import { registerTools } from './tools/index.ts'
import { version } from './version.ts'

export interface ServerOptions {
  /** The backend's address (the API is under /api) */
  apiUrl: string
  logger: Logger
  /** For tests */
  fetch?: typeof globalThis.fetch
}

const INSTRUCTIONS = `Elite BGS tracks the Elite Dangerous background simulation (BGS): minor factions, their influence and states in each populated system, conflicts, stations, PowerPlay and the daily tick, with history. Data comes from players' game clients through EDDN, so a system is only as current as its last visit (see each record's updated_at). Influence is a faction's share of a system, in percent. Start with search_factions or search_systems to find exact names, then get_faction or get_system; use the history tools for trends. Display names such as "Boom" or "Democracy" are accepted in filters; elitebgs://reference/names lists them.`

const KINDS: NameKind[] = ['state', 'superpower', 'economy', 'government', 'security', 'station', 'happiness']

/**
 * A factory for MCP servers. Each server reads the API as the client it serves: over HTTP the
 * client's IP (set in X-Forwarded-For by the app, from the trusted proxy's) goes with each API
 * request, so the API's per-IP limit applies to each MCP client. The in-game names are shared.
 */
export function serverFactory({ apiUrl, logger, fetch }: ServerOptions) {
  const own = createApi({ baseUrl: apiUrl, ...(fetch ? { fetch } : {}) })
  const getNames = cachedNames(() => own.getInGameIds())
  return (request?: McpRequestContext): McpServer => {
    const clientIp = request?.requestInfo?.headers.get('x-forwarded-for') ?? undefined
    const api = createApi({ baseUrl: apiUrl, clientIp, ...(fetch ? { fetch } : {}) })
    const server = new McpServer({ name: 'elitebgs', title: 'Elite BGS', version }, { instructions: INSTRUCTIONS })
    registerTools(server, { api, getNames, logger })
    server.registerResource(
      'names',
      'elitebgs://reference/names',
      {
        title: 'Display names',
        description:
          'The display names tools accept in filters and show in results, by kind: faction states, allegiances (superpowers), economies, governments, security levels, station types and happiness levels.',
        mimeType: 'application/json',
      },
      async (uri) => {
        const names = await getNames()
        const choices = Object.fromEntries(KINDS.map((kind) => [kind, names.choices(kind)]))
        return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(choices) }] }
      },
    )
    return server
  }
}
