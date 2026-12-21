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

// Logging: one JSON line per event on stdout, which systemd sends to journald. In development
// the start:dev scripts pipe it through pino-pretty, so the code has no pretty mode.

import type { IncomingMessage, ServerResponse } from 'node:http'

import { pino, type Logger } from 'pino'
import { pinoHttp, type HttpLogger } from 'pino-http'
import { z } from 'zod'

export type { Logger }

/** LOG_LEVEL, for each service's config schema */
export const logEnv = {
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
}

/**
 * Paths whose values never reach the log: credentials, cookies and sessions, and the EDDN
 * uploader id (the closest thing a message has to a commander's identity).
 */
export const redactPaths = [
  'req.headers.cookie',
  'req.headers.authorization',
  'res.headers["set-cookie"]',
  '*.password',
  '*.secret',
  '*.token',
  '*.apiKey',
  '*.cookie',
  '*.session',
  'message.header.uploaderID',
  '*.message.header.uploaderID',
]

export interface LoggerSettings {
  service: string
  version: string
  level?: string
  /** Where the lines go (default stdout); tests pass a stream */
  destination?: pino.DestinationStream
}

export function createLogger({ service, version, level = 'info', destination }: LoggerSettings): Logger {
  const options: pino.LoggerOptions = {
    level,
    // In place of pid and hostname: journald records both
    base: { service, version },
    // Level names, not numbers, so journalctl output can be read and grepped
    formatters: { level: (label) => ({ level: label }) },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: redactPaths, censor: '[redacted]' },
  }
  return destination ? pino(options, destination) : pino(options)
}

// Query parameters whose values are secrets: the OAuth callback's code and state, and anything
// named like a credential
const SECRET_PARAM = /^(code|state|token|access_token|refresh_token|secret|password|api_?key|key)$/i

/** A request URL as it may be logged: the values of secret query parameters replaced. */
export function loggableUrl(url: string): string {
  const query = url.indexOf('?')
  if (query === -1) return url
  const params = new URLSearchParams(url.slice(query + 1))
  let changed = false
  for (const name of new Set(params.keys())) {
    if (SECRET_PARAM.test(name)) {
      params.set(name, '[redacted]')
      changed = true
    }
  }
  return changed ? `${url.slice(0, query)}?${params.toString()}` : url
}

interface ExpressRequest extends IncomingMessage {
  ip?: string
  originalUrl?: string
}

/**
 * The access log: one line per finished request with method, URL, status and time, at warn for
 * 4xx and error for 5xx. GET /health is left out (monitors call it every few seconds).
 */
export function accessLog(logger: Logger): HttpLogger {
  return pinoHttp({
    logger,
    wrapSerializers: false,
    autoLogging: { ignore: (req) => req.url === '/health' },
    customLogLevel: (_req, res, error) => {
      if (error || res.statusCode >= 500) return 'error'
      return res.statusCode >= 400 ? 'warn' : 'info'
    },
    serializers: {
      // Only what an access log needs: no headers, so no cookies or bearer secrets
      req: (req: ExpressRequest) => ({
        method: req.method,
        url: loggableUrl(req.originalUrl ?? req.url ?? ''),
        remoteAddress: req.ip ?? req.socket.remoteAddress,
        userAgent: req.headers['user-agent'],
      }),
      res: (res: ServerResponse) => ({ statusCode: res.statusCode }),
    },
  })
}
