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

// Starting and stopping a service's HTTP server.

import { createServer, type RequestListener, type Server } from 'node:http'

import type { Logger } from './log.ts'

export interface HttpSettings {
  host: string
  /** A port number, or a named pipe or Unix socket path */
  port: string
}

export interface ListenOptions extends HttpSettings {
  logger: Logger
}

/** A port number when PORT is one, otherwise the pipe or socket path it names. */
export function parsePort(port: string): number | string {
  return /^\d+$/.test(port) ? Number(port) : port
}

/**
 * Listen on the configured address. Resolves once listening; rejects, with a message that
 * says why, when the address can't be used (in use, or needing privileges).
 */
export function listenHttp(listener: RequestListener, { host, port, logger }: ListenOptions): Promise<Server> {
  const target = parsePort(port)
  const server = createServer(listener)
  return new Promise((resolve, reject) => {
    server.once('error', (error: NodeJS.ErrnoException) => {
      const where = typeof target === 'string' ? `Pipe ${target}` : `Port ${String(target)}`
      if (error.code === 'EACCES') reject(new Error(`${where} requires elevated privileges`))
      else if (error.code === 'EADDRINUSE') reject(new Error(`${where} is already in use`))
      else reject(error)
    })
    server.once('listening', () => {
      const address = server.address()
      logger.info(
        `Listening on ${typeof address === 'string' ? `pipe ${address}` : `http://${host}:${String(address?.port)}`}`,
      )
      resolve(server)
    })
    if (typeof target === 'string') server.listen(target)
    else server.listen(target, host)
  })
}

/**
 * Stop accepting connections and wait for the requests in progress to finish. Idle
 * keep-alive connections close at once; any still busy after `graceMs` are cut.
 */
export function closeHttp(server: Server, graceMs = 10000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      server.closeAllConnections()
    }, graceMs)
    timer.unref()
    server.close((err) => {
      clearTimeout(timer)
      if (err) reject(err)
      else resolve()
    })
    server.closeIdleConnections()
  })
}
