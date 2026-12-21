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

// What every part of the journal works with: database access, the clock and the source name.

import type { ListenerData } from '../data/listener.ts'

export interface JournalContext {
  readonly data: ListenerData
  /** The current time in ms (tests replay old messages as if they were live) */
  readonly now: () => number
  /** Recorded as updated_by in history */
  readonly source: string
}
