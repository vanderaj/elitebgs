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

// What every Elite BGS service shares. The settings loader alone is @elitebgs/service/env.

export { bool, bugsnagEnv, httpEnv, loadConfig, requireWhen, type LoadConfigOptions } from './config.ts'
export { formatConfigError, loadEnv, type ConfigIssue } from './env.ts'
export {
  BadRequestError,
  ForbiddenError,
  isOperational,
  NotFoundError,
  OperationalError,
  UnavailableError,
} from './errors.ts'
export { closeHttp, listenHttp, parsePort, type HttpSettings, type ListenOptions } from './http.ts'
export { InFlight, Lifecycle, type LifecycleOptions } from './lifecycle.ts'
export { accessLog, createLogger, loggableUrl, logEnv, redactPaths, type Logger, type LoggerSettings } from './log.ts'
export { WorkQueue, type WorkQueueOptions, type WorkQueueStats } from './queue.ts'
export { createReporter, isClientError, prepareReport, type Reporter, type ReporterSettings } from './report.ts'
