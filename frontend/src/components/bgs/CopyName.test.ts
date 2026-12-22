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
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { useClipboardStore } from '@/stores/clipboard'
import { expectNoAxeViolations } from '@/test/axe'
import CopyName from './CopyName.vue'

// The clipboard, stubbed: each test says how writing answers
const clip = vi.hoisted(() => ({
  answer: (): Promise<void> => Promise.resolve(),
  written: [] as string[],
}))
function writeText(text: string): Promise<void> {
  clip.written.push(text)
  return clip.answer()
}

function setup(slot?: string) {
  const pinia = createPinia()
  setActivePinia(pinia)
  return mount(CopyName, {
    props: { name: "Sovereign's Reach" },
    slots: slot ? { default: slot } : {},
    attachTo: document.body,
    global: { plugins: [pinia, createVuetify({ components, directives })] },
  })
}

describe('CopyName', () => {
  beforeEach(() => {
    clip.answer = () => Promise.resolve()
    clip.written = []
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  })
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('shows the name, or the content given, with a button named for it', async () => {
    const plain = setup()
    expect(plain.text()).toBe("Sovereign's Reach")
    expect(plain.get('button').attributes('aria-label')).toBe("Copy Sovereign's Reach")
    await expectNoAxeViolations(plain.element)
    const linked = setup('<a href="/systems/s1">Sovereign&apos;s Reach</a>')
    expect(linked.get('a').text()).toBe("Sovereign's Reach")
  })

  it('copies the name and says so', async () => {
    const wrapper = setup()
    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(clip.written).toEqual(["Sovereign's Reach"])
    const clipboard = useClipboardStore()
    expect(clipboard.shown).toBe(true)
    expect(clipboard.message).toBe("Copied “Sovereign's Reach”")
  })

  it('says when the browser refuses', async () => {
    clip.answer = () => Promise.reject(new Error('denied'))
    const wrapper = setup()
    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(useClipboardStore().message).toBe('Could not copy: the browser blocked the clipboard.')
  })
})
