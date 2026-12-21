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

import { onScopeDispose } from 'vue'

/**
 * For a view whose request can be overtaken (by typing, paging or a changed id). `start()` aborts
 * the previous request and gives a signal for the new one: pass it to the fetch, and after each
 * await drop the answer if `signal.aborted` is set. The last request is aborted when the component
 * or store goes away.
 */
export function useLatestRequest() {
  let controller: AbortController | undefined

  function start(): AbortSignal {
    controller?.abort()
    controller = new AbortController()
    return controller.signal
  }

  function cancel(): void {
    controller?.abort()
    controller = undefined
  }

  onScopeDispose(cancel, true)
  return { start, cancel }
}
