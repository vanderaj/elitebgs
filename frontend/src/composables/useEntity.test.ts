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

import { describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import { useEntity } from './useEntity'

const ID = '6b270317864ee4e985ee3ba6'
const OTHER = '6b2701f1864ee4e985ee358c'
function settle() {
  return new Promise((resolve) => setTimeout(resolve))
}

describe('useEntity', () => {
  it('loads the entity, then reports a missing one', async () => {
    const id = ref(ID)
    const fetcher = vi.fn((key: string) => Promise.resolve(key === ID ? { name: 'Carcosa' } : null))
    const { entity, state } = useEntity(id, fetcher)
    await settle()
    expect(state.value).toBe('loaded')
    expect(entity.value?.name).toBe('Carcosa')
    id.value = OTHER
    await settle()
    expect(state.value).toBe('not-found')
  })

  it('does not ask for an id that cannot exist', async () => {
    const fetcher = vi.fn()
    const { state } = useEntity(ref('not-an-id'), fetcher)
    await nextTick()
    expect(state.value).toBe('not-found')
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('reports a failed request', async () => {
    const { state } = useEntity(ref(ID), () => Promise.reject(new Error('500')))
    await settle()
    expect(state.value).toBe('failed')
  })

  it('keeps the latest id’s answer when an older one arrives last', async () => {
    const answers = new Map<string, (value: { name: string } | null) => void>()
    const id = ref(ID)
    const { entity } = useEntity<{ name: string }>(id, (key) => new Promise((resolve) => answers.set(key, resolve)))
    id.value = OTHER
    await nextTick()
    answers.get(OTHER)!({ name: 'newer' })
    await settle()
    answers.get(ID)!({ name: 'older' })
    await settle()
    expect(entity.value?.name).toBe('newer')
  })
})
