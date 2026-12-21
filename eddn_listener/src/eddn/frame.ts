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

// An EDDN frame: a zlib-compressed JSON envelope. The relay feed is plain TCP, so a frame is
// untrusted: inflating one without a limit would let a small "zip bomb" fill the memory and
// block the process.

import { inflateSync } from 'node:zlib'

/**
 * The most a frame may inflate to. EDDN messages are a few kilobytes; the largest (commodity
 * markets, long routes) stay well under a megabyte.
 */
export const MAX_ENVELOPE_BYTES = 2 * 1024 * 1024

/** The envelope in a frame; throws when it doesn't inflate (or would pass the limit) or isn't JSON. */
export function decodeFrame(frame: Buffer): unknown {
  let json: Buffer
  try {
    json = inflateSync(frame, { maxOutputLength: MAX_ENVELOPE_BYTES })
  } catch (err) {
    if (err instanceof RangeError) {
      throw new Error(`EDDN frame larger than ${String(MAX_ENVELOPE_BYTES)} bytes inflated: ignored`, { cause: err })
    }
    throw err
  }
  return JSON.parse(json.toString())
}
