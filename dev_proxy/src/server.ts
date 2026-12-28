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

import express from 'express'
import { createProxyMiddleware } from 'http-proxy-middleware'

import { accessLog } from '@elitebgs/service'

import { config } from './config.ts'
import { logger } from './log.ts'

export const app = express()

app.disable('x-powered-by')
// Before the proxies, or it never sees a request
app.use(accessLog(logger))

// Bodies pass through untouched: parsing them here would consume them before they're proxied
app.use(createProxyMiddleware({ target: config.targets.backend, pathFilter: ['/api', '/auth', '/frontend'] }))
app.use(createProxyMiddleware({ target: config.targets.mcp, pathFilter: ['/mcp'] }))
app.use(createProxyMiddleware({ target: config.targets.frontend }))
