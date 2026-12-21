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

// A minimal service for lifecycle.test.ts: an HTTP server with a slow route and a shutdown
// that waits for it. Prints what happens, so the test can follow along.

import { closeHttp, createLogger, InFlight, Lifecycle, listenHttp } from '../../src/index.ts'

const logger = createLogger({ service: 'fixture', version: '0.0.0' })

const work = new InFlight()
const lifecycle = new Lifecycle({
  logger,
  reportError: (err) => {
    console.error('reported', err instanceof Error ? err.message : String(err))
    return Promise.resolve()
  },
  deadlineMs: Number(process.env.DEADLINE_MS ?? 5000),
})

await lifecycle.start(async () => {
  if (process.env.FAIL_START === 'true') throw new Error('database unreachable')
  if (process.env.CRASH === 'true') {
    setTimeout(() => {
      throw new Error('broken invariant')
    }, 50)
  }
  lifecycle.onShutdown('resource', () => {
    console.log('resource closed')
  })
  const server = await listenHttp(
    (_req, res) => {
      void work.run(
        new Promise<void>((resolve) => {
          setTimeout(
            () => {
              res.end('done')
              console.log('slow work finished')
              resolve()
            },
            Number(process.env.WORK_MS ?? 300),
          )
        }),
      )
    },
    { host: '127.0.0.1', port: '0', logger },
  )
  lifecycle.onShutdown('http', () => closeHttp(server))
  lifecycle.onShutdown('work', () => work.drained())
})
