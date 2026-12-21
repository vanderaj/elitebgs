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

import { createTestingPinia } from '@pinia/testing'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import EntityAdd from './EntityAdd.vue'

// The name search, stubbed: each request's signal is kept and it answers when the test says so
const api = vi.hoisted(() => ({
  signals: [] as AbortSignal[],
  answers: [] as Array<(value: { data: { docs: Array<{ _id: string; name: string }> } }) => void>,
}))
vi.mock('@/api/client', async (actual) => ({
  ...(await actual<typeof import('@/api/client')>()),
  api: {
    GET: (_path: string, init: { signal: AbortSignal }) => {
      api.signals.push(init.signal)
      return new Promise((resolve) => api.answers.push(resolve))
    },
  },
}))

// The field's loading bar is hidden from assistive technology when it isn't loading
function loadingShown(wrapper: ReturnType<typeof setup>) {
  return wrapper.find('[role="progressbar"][aria-hidden="false"]').exists()
}

function setup() {
  return mount(EntityAdd, {
    props: { kind: 'factions' },
    global: {
      plugins: [createVuetify({ components, directives }), createTestingPinia({ createSpy: vi.fn })],
    },
  })
}

describe('EntityAdd', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    api.signals.length = 0
    api.answers.length = 0
  })
  afterEach(() => vi.useRealTimers())

  it('searches once typing pauses', async () => {
    const wrapper = setup()
    await wrapper.get('input').setValue('Mot')
    await vi.advanceTimersByTimeAsync(299)
    expect(api.signals).toHaveLength(0)
    await wrapper.get('input').setValue('Moth')
    await vi.advanceTimersByTimeAsync(300)
    expect(api.signals).toHaveLength(1)
  })

  it('drops a search in progress when the box is cleared', async () => {
    const wrapper = setup()
    await wrapper.get('input').setValue('Mother')
    await vi.advanceTimersByTimeAsync(300)
    expect(loadingShown(wrapper)).toBe(true)
    await wrapper.get('input').setValue('')
    expect(api.signals[0]?.aborted).toBe(true)
    // Its answer, arriving late, changes nothing
    api.answers[0]?.({ data: { docs: [{ _id: 'f1', name: 'Mother Gaia' }] } })
    await vi.advanceTimersByTimeAsync(0)
    expect(loadingShown(wrapper)).toBe(false)
    expect(wrapper.vm.$el.textContent).not.toContain('Mother Gaia')
  })
})
