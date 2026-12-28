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

// The HTTP side: Streamable HTTP at /mcp, and /health for systemd and monitoring. nginx serves
// /mcp from the site's own address; Host and Origin are checked here against it (DNS rebinding).

import type { ErrorRequestHandler, RequestHandler } from 'express'
import { createMcpExpressApp } from '@modelcontextprotocol/express'
import { toNodeHandler } from '@modelcontextprotocol/node'
import { createMcpHandler, type McpServerFactory } from '@modelcontextprotocol/server'
import { rateLimit } from 'express-rate-limit'
import { accessLog, InFlight, type Logger } from '@elitebgs/service'

export interface AppOptions {
  createServer: McpServerFactory
  logger: Logger
  /** The site's public host name, allowed in Host and Origin besides localhost */
  publicHost: string
  /** Express 'trust proxy' (which peers may set X-Forwarded-For) */
  trustProxy: boolean | number | string
  /** MCP requests per client IP per minute */
  rateLimit: number
  /** MCP requests handled at once */
  concurrency: number
  /** Whether the API answers: for /health */
  checkApi: () => Promise<boolean>
  /** Bugsnag's Express middleware, when crash reporting is on */
  bugsnag?: { requestHandler: RequestHandler; errorHandler: ErrorRequestHandler } | undefined
}

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]']

export function createApp(options: AppOptions) {
  const { logger } = options
  const hosts = [...new Set([options.publicHost, ...LOCAL_HOSTS])]
  // JSON bodies of up to 64 kB: tool arguments are short
  const app = createMcpExpressApp({ host: '127.0.0.1', allowedHosts: hosts, allowedOrigins: hosts, jsonLimit: '64kb' })
  app.set('trust proxy', options.trustProxy)
  const production = app.get('env') === 'production'

  if (options.bugsnag) app.use(options.bugsnag.requestHandler)
  app.use(accessLog(logger))

  const inFlight = new InFlight()
  const stats = { requests: 0, busy: 0, limited: 0 }
  let apiCheck: { at: number; up: boolean } | undefined

  // For systemd and monitoring: healthy while the API answers (checked at most every 30 s)
  app.get('/health', async (_req, res) => {
    if (!apiCheck || Date.now() - apiCheck.at > 30_000) {
      apiCheck = { at: Date.now(), up: await options.checkApi().catch(() => false) }
    }
    res.status(apiCheck.up ? 200 : 503).json({
      healthy: apiCheck.up,
      api: apiCheck.up ? 'up' : 'down',
      inFlight: inFlight.size,
      ...stats,
    })
  })

  const handler = createMcpHandler(options.createServer, {
    // One JSON answer per request: no tool sends progress, so no streams are held open
    responseMode: 'json',
    maxSubscriptions: 16,
    logger: {
      debug: (...args) => {
        logger.debug({ args }, 'mcp')
      },
      warn: (...args) => {
        logger.warn({ args }, 'mcp')
      },
    },
    onerror: (err) => {
      logger.warn({ err }, 'mcp request rejected')
    },
  })
  const node = toNodeHandler(handler)

  const limiter = rateLimit({
    windowMs: 60 * 1000,
    limit: options.rateLimit,
    identifier: 'mcp',
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => {
      stats.limited++
      res.status(429).set('Retry-After', '60').json({ message: 'Too many requests: wait a minute and try again.' })
    },
  })

  app.all('/mcp', limiter, (req, res) => {
    if (inFlight.size >= options.concurrency) {
      stats.busy++
      res.status(503).set('Retry-After', '5').json({ message: 'The MCP server is busy: try again in a few seconds.' })
      return
    }
    stats.requests++
    // The client's IP as Express worked it out (X-Forwarded-For only from trusted proxies): the
    // tools pass it to the API, whose per-IP limit then applies to this client
    req.headers['x-forwarded-for'] = req.ip ?? ''
    void inFlight.run(node(req, res, req.body))
  })

  if (options.bugsnag) app.use(options.bugsnag.errorHandler)

  // Error handler: a JSON body that doesn't parse is the client's mistake; anything else is a fault
  const errorHandler: ErrorRequestHandler = (err: { status?: number; message?: string }, _req, res, _next) => {
    const status = err.status ?? 500
    if (status >= 500) logger.error({ err }, err.message ?? 'request failed')
    res.status(status).json({ message: status >= 500 && production ? 'Internal Server Error' : err.message })
  }
  app.use(errorHandler)

  return { app, inFlight, close: () => handler.close() }
}
