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

import { describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter, type RouteLocationRaw } from 'vue-router'
import { routes } from './index'

function appRouter() {
  return createRouter({ history: createMemoryHistory(), routes })
}

describe('routes', () => {
  it('resolves each detail page by name and id', () => {
    const router = appRouter()
    expect(router.resolve({ name: 'system-detail', params: { systemId: 'abc' } }).path).toBe('/systems/abc')
    expect(router.resolve({ name: 'faction-detail', params: { factionId: 'abc' } }).path).toBe('/factions/abc')
    expect(router.resolve({ name: 'station-detail', params: { stationId: 'abc' } }).path).toBe('/stations/abc')
    expect(router.resolve('/no/such/page').name).toBe('not-found')
  })

  it('has a unique name for every page', () => {
    const names = appRouter()
      .getRoutes()
      .map((r) => r.name)
      .filter(Boolean)
    expect(new Set(names).size).toBe(names.length)
  })

  // Compile-time checks: vue-tsc fails if a line below stops being an error, so the typed route
  // map (see index.ts) can't quietly fall back to plain strings
  it('rejects unknown names and wrong params when type checking', () => {
    const locations: RouteLocationRaw[] = [
      { name: 'system-detail', params: { systemId: 'abc' } },
      // @ts-expect-error: no route has this name
      { name: 'sytem-detail', params: { systemId: 'abc' } },
      // @ts-expect-error: a system page takes a systemId
      { name: 'system-detail', params: { factionId: 'abc' } },
    ]
    expect(locations).toHaveLength(3)
  })
})
