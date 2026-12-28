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
import { pageSizeOptions, toPageSize } from './usePagedList'

describe('page sizes', () => {
  it('offers 25 and 50 only when the results fill more than one page of 10', () => {
    expect(pageSizeOptions(0)).toEqual([10])
    expect(pageSizeOptions(10)).toEqual([10])
    expect(pageSizeOptions(11)).toEqual([10, 25, 50])
  })

  it('keeps a size the API serves, and falls back to 10 for any other', () => {
    expect(toPageSize(25)).toBe(25)
    expect(toPageSize(50)).toBe(50)
    for (const other of [-1, 0, 7, 100, Number.NaN]) expect(toPageSize(other)).toBe(10)
  })
})
