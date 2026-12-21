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

// Entry point: connect to PostgreSQL (and Redis, if the cache is on), and serve the API and the website's backend.

import { createServer } from 'node:http'

import { config } from './config.ts'
import { app } from './server.ts'

// A port number, or a named pipe
const port = Number.isNaN(Number.parseInt(config.http.port, 10))
  ? config.http.port
  : Number.parseInt(config.http.port, 10)
app.set('port', port)

const server = createServer(app)
const bind = typeof port === 'string' ? `Pipe ${port}` : `Port ${String(port)}`

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.syscall !== 'listen') throw error
  if (error.code === 'EACCES' || error.code === 'EADDRINUSE') {
    console.error(`${bind} ${error.code === 'EACCES' ? 'requires elevated privileges' : 'is already in use'}`)
    process.exit(1)
  }
  throw error
})

server.on('listening', () => {
  const address = server.address()
  console.log(`Listening to ${typeof address === 'string' ? `pipe ${address}` : `port ${String(address?.port)}`}`)
  console.log(`Environment: ${String(app.get('env'))}`)
})

// Listen on the configured address and port (localhost unless HOST says otherwise)
if (typeof port === 'string') server.listen(port)
else server.listen(port, config.http.host)
