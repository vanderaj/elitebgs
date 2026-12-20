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
import { chunk } from './entities'

describe('chunk', () => {
  it('splits ids into pages of 10', () => {
    const ids = Array.from({ length: 23 }, (_, i) => String(i))
    expect(chunk(ids).map((part) => part.length)).toEqual([10, 10, 3])
    expect(chunk([])).toEqual([])
  })
})
