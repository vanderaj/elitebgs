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

// A fake Elite BGS API for the tests, and an MCP client connected to a server that reads it.

import { Client } from '@modelcontextprotocol/client'
import { InMemoryTransport } from '@modelcontextprotocol/server'
import { createLogger } from '@elitebgs/service'

import { serverFactory } from '../src/mcp.ts'

export const logger = createLogger({ service: 'mcp-test', version: 'test', level: 'silent' })

export const NAMES = {
  state: { none: { name: 'None' }, boom: { name: 'Boom' }, war: { name: 'War' }, expansion: { name: 'Expansion' } },
  superpower: { federation: { name: 'Federation' }, independent: { name: 'Independent' } },
  economy: { '$economy_refinery;': { name: 'Refinery' }, '$economy_service;': { name: 'Service' } },
  government: { '$government_democracy;': { name: 'Democracy' }, '$government_anarchy;': { name: 'Criminal' } },
  security: { '$system_security_high;': { name: 'High' } },
  station: { orbis: { name: 'Orbis Starport' } },
  happiness: { '$faction_happinessband2;': { name: 'Happy' } },
}

export function page(docs: unknown[]) {
  return { docs, total: docs.length, limit: 10, page: 1, pages: 1, pagingCounter: 1 }
}

export function presenceIn(system: string, influence: number, active: string[] = []) {
  return {
    system_name: system,
    system_name_lower: system.toLowerCase(),
    system_id: '6b2702f0864ee4e985ee3ab1',
    state: active[0] ?? 'none',
    influence,
    happiness: '$faction_happinessband2;',
    active_states: active.map((state) => ({ state })),
    pending_states: [],
    recovering_states: [],
    conflicts: [],
    updated_at: '2026-12-27T20:00:00.000Z',
  }
}

export interface FakeRequest {
  path: string
  query: URLSearchParams
  headers: Headers
}

/** A fetch that answers each API path from `routes`, recording the requests. */
export function fakeApi(routes: Record<string, (query: URLSearchParams) => unknown>) {
  const requests: FakeRequest[] = []
  const fetch = (input: Request | string | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    const path = url.pathname.replace(/^\/api/, '')
    requests.push({ path, query: url.searchParams, headers: request.headers })
    if (path === '/ingameids/all') return Promise.resolve(Response.json(NAMES))
    const route = routes[path]
    if (!route) return Promise.resolve(Response.json({ message: 'Not Found' }, { status: 404 }))
    return Promise.resolve(route(url.searchParams)).then((body) =>
      body instanceof Response ? body : Response.json(body),
    )
  }
  return { fetch, requests }
}

/** An MCP client connected, in memory, to a server reading the fake API. */
export async function connect(api: ReturnType<typeof fakeApi>) {
  const createServer = serverFactory({ apiUrl: 'http://api.test', logger, fetch: api.fetch })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await createServer().connect(serverSide)
  const client = new Client({ name: 'test', version: '1.0.0' })
  await client.connect(clientSide)
  return client
}

/** A tool call's text blocks and structured content. */
export async function call(client: Client, name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args })
  const content = result.content as { type: string; text: string }[]
  return {
    isError: result.isError === true,
    summary: content[0]?.text ?? '',
    data: result.structuredContent,
  }
}
