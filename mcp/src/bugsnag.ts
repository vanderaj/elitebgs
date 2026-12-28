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

// Error reporting for this service (see @elitebgs/service).

import { createReporter } from '@elitebgs/service'

import { config } from './config.ts'
import { logger } from './log.ts'
import { version } from './version.ts'

export const reporter = createReporter({ ...config.bugsnag, version, logger })

/** The Bugsnag client, or null when crash reporting is off. */
export const bugsnagClient = reporter.client

/** Log an error, and send it to Bugsnag when that is on. */
export function reportError(err: unknown, metadata: Record<string, unknown> = {}): void {
  void reporter.reportError(err, metadata)
}
