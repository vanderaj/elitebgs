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

// This service's logger (see @elitebgs/service): JSON lines for journald. They go to stderr, not
// stdout, because over stdio the MCP protocol itself uses stdout.

import { createLogger } from '@elitebgs/service'
import pino from 'pino'

import { config } from './config.ts'
import { version } from './version.ts'

export const logger = createLogger({
  service: 'mcp',
  version,
  level: config.log.level,
  destination: pino.destination(2),
})
