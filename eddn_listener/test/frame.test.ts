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

import { deflateSync } from 'node:zlib'

import { describe, expect, it } from 'vitest'

import { MAX_ENVELOPE_BYTES, decodeFrame } from '../src/eddn/frame.ts'

describe('decodeFrame', () => {
  it('inflates and parses an envelope', () => {
    const envelope = { $schemaRef: 'https://eddn.edcd.io/schemas/journal/1', message: { event: 'FSDJump' } }
    expect(decodeFrame(deflateSync(JSON.stringify(envelope)))).toEqual(envelope)
  })

  it('refuses a frame that would inflate past the limit (a zip bomb) without inflating it all', () => {
    // 64 MiB of spaces compresses to about 64 KiB
    const bomb = deflateSync(Buffer.alloc(64 * 1024 * 1024, ' '))
    expect(bomb.length).toBeLessThan(MAX_ENVELOPE_BYTES)
    expect(() => decodeFrame(bomb)).toThrow(/larger than 2097152 bytes inflated/)
  })

  it('throws on a frame that is not zlib or not JSON', () => {
    expect(() => decodeFrame(Buffer.from('not zlib'))).toThrow()
    expect(() => decodeFrame(deflateSync('not json'))).toThrow(SyntaxError)
  })
})
