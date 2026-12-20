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

// SVG to PNG for the chart images, in a child process per image (svg-to-png.ts).
// resvg is native code: when it crashed on a chart it took the whole backend down with it,
// and a native abort can't be caught in JavaScript, not even in a worker thread. A child
// process limits a crash to that one request. Renders are also bounded in number and time,
// so chart requests can't tie up the server's CPU.

import { spawn } from 'node:child_process'
import path from 'node:path'

import { HttpError } from '../utilities/http_error.ts'

const SCRIPT = path.join(import.meta.dirname, 'svg-to-png.ts')
export const MAX_RUNNING = 2
export const MAX_WAITING = 8
const TIMEOUT_MS = 20000
const MAX_PNG_BYTES = 32 * 1024 * 1024

let running = 0
const waiting: (() => void)[] = []

/** Wait for a free render slot; 503 when too many renders are already queued. */
function acquire(): Promise<void> {
  if (running < MAX_RUNNING) {
    running++
    return Promise.resolve()
  }
  if (waiting.length >= MAX_WAITING) {
    return Promise.reject(new HttpError(503, 'Too many chart images being drawn: try again shortly'))
  }
  return new Promise((resolve) => {
    waiting.push(resolve)
  })
}

function release(): void {
  const next = waiting.shift()
  if (next) next()
  else running--
}

function render(svg: string, width: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // The child needs nothing from the environment, and gets none of its secrets
    const child = spawn(process.execPath, [SCRIPT, String(width)], { env: {}, stdio: ['pipe', 'pipe', 'pipe'] })
    const out: Buffer[] = []
    let outBytes = 0
    let err = ''
    let failure: Error | undefined
    const timer = setTimeout(() => {
      failure = new Error(`PNG rendering took longer than ${String(TIMEOUT_MS)} ms`)
      child.kill('SIGKILL')
    }, TIMEOUT_MS)
    child.stdout.on('data', (chunk: Buffer) => {
      outBytes += chunk.length
      if (outBytes > MAX_PNG_BYTES) {
        failure = new Error('PNG rendering produced too large an image')
        child.kill('SIGKILL')
      } else {
        out.push(chunk)
      }
    })
    child.stderr.on('data', (chunk: Buffer) => {
      if (err.length < 2000) err += chunk.toString()
    })
    child.on('error', (e: Error) => {
      failure = e
    })
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      if (!failure && code === 0) {
        resolve(Buffer.concat(out))
        return
      }
      reject(
        failure ?? new Error(`PNG rendering failed (${signal ?? `exit ${String(code)}`}): ${err.trim().slice(0, 500)}`),
      )
    })
    // The child may die before reading everything
    child.stdin.on('error', () => {
      // Reported by 'close'
    })
    child.stdin.end(svg)
  })
}

/** Convert an SVG to a PNG `width` pixels wide. */
export async function svgToPng(svg: string, width: number): Promise<Buffer> {
  await acquire()
  try {
    return await render(svg, width)
  } finally {
    release()
  }
}
