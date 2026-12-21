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

// Both are CommonJS packages whose types declare an ES default export, so TypeScript (NodeNext)
// sees the default under .default; Node provides it there too.
const Bugsnag = BugsnagModule.default
const BugsnagPluginExpress = BugsnagPluginExpressModule.default

export interface ReporterSettings {
  enabled: boolean
  apiKey?: string | undefined
  /** The application version, sent with each report */
  version: string
}

export interface Reporter {
  /** The Bugsnag client, or null when crash reporting is off */
  readonly client: Client | null
  /** Log an error, and send it to Bugsnag when that is on. */
  reportError(err: unknown, metadata?: Record<string, unknown>): void
}

/** Start Bugsnag (once per process) when it is enabled, and return the reporter. */
export function createReporter({ enabled, apiKey, version }: ReporterSettings): Reporter {
  const client = enabled
    ? Bugsnag.start({
        apiKey: apiKey ?? '',
        enabledReleaseStages: ['development', 'production'],
        plugins: [BugsnagPluginExpress],
        // The Express plugin sends request headers with each report: keep session cookies and
        // bearer secrets out of them (Bugsnag redacts only "password" by default)
        redactedKeys: ['password', /^cookie$/i, /^set-cookie$/i, /^authorization$/i, /secret/i, /token/i],
        appVersion: version,
      })
    : null
  return {
    client,
    reportError(err, metadata = {}) {
      client?.notify(err instanceof Error ? err : new Error(String(err)), (event) => {
        event.addMetadata('Custom', metadata)
      })
      console.log(err)
    },
  }
}
