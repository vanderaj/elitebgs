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

// Settings from the environment, read once and checked here (CLAUDE.md: nothing else reads process.env).

import path from 'node:path'

import { z } from 'zod'

import { httpEnv, loadConfig, logEnv } from '@elitebgs/service'

const env = loadConfig({
  service: 'dev_proxy',
  dir: path.join(import.meta.dirname, '..'),
  // localhost only by default: the proxy forwards to the backend with no checks of its own
  schema: z.object({ ...httpEnv('3010'), ...logEnv }),
})

export const config = Object.freeze({
  http: { host: env.HOST, port: env.PORT },
  log: { level: env.LOG_LEVEL },
  // The dev servers' fixed ports (npm run start:dev): backend 3011, Vite 3012, MCP server 3016
  targets: { backend: 'http://127.0.0.1:3011', frontend: 'http://127.0.0.1:3012', mcp: 'http://127.0.0.1:3016' },
})
