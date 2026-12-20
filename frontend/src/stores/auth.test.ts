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

const respond = (body: unknown, status = 200) =>
  vi.fn(() =>
    Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
  )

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
