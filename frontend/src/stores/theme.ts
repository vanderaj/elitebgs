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

import { defineStore } from 'pinia'
import { ref } from 'vue'

export type ThemeName = 'light' | 'dark'

// Same key as the old site, so returning visitors keep their choice
const STORAGE_KEY = 'theme'

// The stored choice, else the system preference
export const initialTheme = (): ThemeName => {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored === 'light' || stored === 'dark') return stored
  } catch {
    // Storage can be unavailable (privacy modes): fall through
  }
  return globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export const useThemeStore = defineStore('theme', () => {
  const name = ref<ThemeName>(initialTheme())

  const set = (theme: ThemeName) => {
    name.value = theme
    try {
      localStorage.setItem(STORAGE_KEY, theme)
    } catch {
      // Not remembered, but still applied
    }
  }

  const toggle = () => set(name.value === 'light' ? 'dark' : 'light')

  return { name, set, toggle }
})
