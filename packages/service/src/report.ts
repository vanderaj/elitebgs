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

// Error reporting: the log, and Bugsnag when it is on.

import BugsnagModule, { type Client } from '@bugsnag/js'
import BugsnagPluginExpressModule from '@bugsnag/plugin-express'

import { loggableUrl, type Logger } from './log.ts'

// Both are CommonJS packages whose types declare an ES default export, so TypeScript (NodeNext)
// sees the default under .default; Node provides it there too.
const Bugsnag = BugsnagModule.default
const BugsnagPluginExpress = BugsnagPluginExpressModule.default

export interface ReporterSettings {
  enabled: boolean
  apiKey?: string | undefined
  /** The application version, sent with each report */
  version: string
  logger: Logger
}

export interface Reporter {
  /** The Bugsnag client, or null when crash reporting is off */
  readonly client: Client | null
  /**
   * Log an error, and send it to Bugsnag when that is on. Resolves once Bugsnag has taken it
   * (at once when it is off): only a crash handler, about to exit, needs to wait.
   */
  reportError(err: unknown, metadata?: Record<string, unknown>): Promise<void>
}

/**
 * Whether an error is the client's mistake (an HTTP status from 400 to 499): an operational
 * error such as BadRequestError, or a body parser's error for JSON that doesn't parse. Express
 * hands these to the error handlers too, but they are answered and in the access log, not faults.
 */
export function isClientError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false
  const { status, statusCode } = err as { status?: unknown; statusCode?: unknown }
  const code = typeof status === 'number' ? status : statusCode
  return typeof code === 'number' && code >= 400 && code < 500
}

/**
 * Bugsnag's onError: drop client errors, which its Express plugin would otherwise report for
 * every bad request (noise, and a way for anyone to use up the quota), and take secret query
 * values out of the request URL.
 */
export function prepareReport(event: { originalError: unknown; request: { url?: string } }): boolean {
  if (isClientError(event.originalError)) return false
  if (event.request.url) event.request.url = loggableUrl(event.request.url)
  return true
}

/** Start Bugsnag (once per process) when it is enabled, and return the reporter. */
export function createReporter({ enabled, apiKey, version, logger }: ReporterSettings): Reporter {
  const client = enabled
    ? Bugsnag.start({
        apiKey: apiKey ?? '',
        enabledReleaseStages: ['development', 'production'],
        plugins: [BugsnagPluginExpress],
        // The Express plugin sends request headers with each report: keep session cookies and
        // bearer secrets out of them (Bugsnag redacts only "password" by default), and the EDDN
        // uploader id out of message metadata
        redactedKeys: [
          'password',
          /^cookie$/i,
          /^set-cookie$/i,
          /^authorization$/i,
          /secret/i,
          /token/i,
          /^uploaderID$/i,
        ],
        // The service's Lifecycle handles uncaught exceptions and rejections (log, report, shut
        // down); Bugsnag's own handlers would exit the process first
        enabledErrorTypes: { unhandledExceptions: false, unhandledRejections: false },
        // Bugsnag's own notices go to the service log
        logger: {
          debug: (...args: unknown[]) => {
            logger.debug({ args }, 'bugsnag')
          },
          info: (...args: unknown[]) => {
            logger.debug({ args }, 'bugsnag')
          },
          warn: (...args: unknown[]) => {
            logger.warn({ args }, 'bugsnag')
          },
          error: (...args: unknown[]) => {
            logger.error({ args }, 'bugsnag')
          },
        },
        appVersion: version,
        // The request URL goes with each report: leave out secret query values (an OAuth code)
        onError: prepareReport,
      })
    : null
  return {
    client,
    reportError(err, metadata = {}) {
      const error = err instanceof Error ? err : new Error(String(err))
      logger.error({ ...metadata, err: error }, error.message)
      if (!client) return Promise.resolve()
      return new Promise((resolve) => {
        client.notify(
          error,
          (event) => {
            event.addMetadata('Custom', metadata)
          },
          () => {
            resolve()
          },
        )
      })
    },
  }
}
