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

// Entry point for local use over stdio (an MCP client starts it: `node mcp/src/stdio.ts`). The
// tools read the API at MCP_API_URL. stdout carries the protocol, so logs go to stderr.

import { serveStdio } from '@modelcontextprotocol/server/stdio'

import { config } from './config.ts'
import { logger } from './log.ts'
import { serverFactory } from './mcp.ts'

const handle = serveStdio(serverFactory({ apiUrl: config.api.url, logger }))
logger.info({ api: config.api.url }, 'serving MCP over stdio')

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void handle.close()
  })
}
