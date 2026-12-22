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

// Copying names to the clipboard, for pasting into the game or other tools. The layout shows
// the outcome in a snackbar (role="status"), so screen readers hear it too.
export const useClipboardStore = defineStore('clipboard', () => {
  const message = ref('')
  const shown = ref(false)

  // Copies the text; answers whether it worked. The browser may refuse (no permission, or a
  // page not served over https), which the message says.
  const copy = async (text: string) => {
    let ok = false
    try {
      await navigator.clipboard.writeText(text)
      ok = true
    } catch {
      ok = false
    }
    message.value = ok ? `Copied “${text}”` : 'Could not copy: the browser blocked the clipboard.'
    shown.value = true
    return ok
  }

  return { message, shown, copy }
})
