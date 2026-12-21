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

import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from './auth'

function respond(body: unknown, status = 200) {
  return vi.fn(() =>
    Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })),
  )
}

describe('auth store', () => {
  beforeEach(() => setActivePinia(createPinia()))
  afterEach(() => vi.unstubAllGlobals())

  it('knows the logged-in user and whether they are an admin', async () => {
    vi.stubGlobal('fetch', respond({ _id: 'a', id: '123', username: 'Cmdr Test', access: 'ADMIN' }))
    const auth = useAuthStore()
    await auth.load()
    expect(auth.authenticated).toBe(true)
    expect(auth.isAdmin).toBe(true)
    expect(auth.user?.username).toBe('Cmdr Test')
  })

  it('treats the empty answer as logged out', async () => {
    vi.stubGlobal('fetch', respond({}))
    const auth = useAuthStore()
    await auth.load()
    expect(auth.authenticated).toBe(false)
    expect(auth.loaded).toBe(true)
  })

  it('treats a failed request as logged out', async () => {
    vi.stubGlobal('fetch', respond('error', 500))
    const auth = useAuthStore()
    await auth.load()
    expect(auth.authenticated).toBe(false)
  })
})

describe('monitoring', () => {
  beforeEach(() => setActivePinia(createPinia()))
  afterEach(() => vi.unstubAllGlobals())

  const user = (systems: string[]) => ({
    _id: 'a',
    id: '123',
    username: 'Cmdr Test',
    access: 'NORMAL',
    systems: systems.map((id) => ({ id, name: id, name_lower: id })),
  })
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })

  it('posts JSON to monitor, then reloads the user', async () => {
    const calls: Array<[string, RequestInit | undefined]> = []
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        calls.push([url, init])
        return Promise.resolve(json(url === '/auth/user' ? user(['s1']) : true))
      }),
    )
    const auth = useAuthStore()
    expect(await auth.setMonitored('systems', 's1', true)).toBe(true)
    expect(calls[0]![0]).toBe('/auth/user/monitor/systems')
    expect(calls[0]![1]).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'application/json' } })
    expect(JSON.parse(calls[0]![1]?.body as string)).toEqual({ systems: ['s1'] })
    expect(auth.isMonitored('systems', 's1')).toBe(true)
  })

  it('names the entity in the delete query', async () => {
    const urls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        urls.push(url)
        return Promise.resolve(json(url === '/auth/user' ? user([]) : true))
      }),
    )
    const auth = useAuthStore()
    expect(await auth.setMonitored('factions', 'f 1', false)).toBe(true)
    expect(urls[0]).toBe('/auth/user/monitor/factions?faction=f+1')
  })

  it('treats the server’s false as a failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => Promise.resolve(json(url === '/auth/user' ? user([]) : false))),
    )
    const auth = useAuthStore()
    expect(await auth.setMonitored('systems', 's1', true)).toBe(false)
    expect(auth.isMonitored('systems', 's1')).toBe(false)
  })
})

describe('deleting the account', () => {
  beforeEach(() => setActivePinia(createPinia()))
  afterEach(() => vi.unstubAllGlobals())

  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })

  it('asks the server to delete the user by record id and forgets the user', async () => {
    const calls: Array<[string, RequestInit | undefined]> = []
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        calls.push([url, init])
        return Promise.resolve(
          json(url === '/auth/user' ? { _id: 'rec1', id: '123', username: 'x', access: 'NORMAL' } : true),
        )
      }),
    )
    const auth = useAuthStore()
    await auth.load()
    expect(await auth.deleteAccount()).toBe(true)
    expect(calls[1]).toEqual(['/auth/user/delete?userid=rec1', { method: 'DELETE' }])
    expect(auth.authenticated).toBe(false)
  })

  it('keeps the user when the server refuses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(
          json(url === '/auth/user' ? { _id: 'rec1', id: '123', username: 'x', access: 'BANNED' } : false),
        ),
      ),
    )
    const auth = useAuthStore()
    await auth.load()
    expect(auth.isBanned).toBe(true)
    expect(await auth.deleteAccount()).toBe(false)
    expect(auth.authenticated).toBe(true)
  })
})
