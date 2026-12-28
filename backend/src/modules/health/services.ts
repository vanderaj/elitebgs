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

// The health of every Elite BGS service, for the admin page: each service's own /health, asked
// on this host at an address from the configuration (never from the request), with a short
// timeout. Only the fields each service is known to report are passed on.

import { z } from 'zod'

export type ServiceStatus = 'up' | 'unhealthy' | 'unreachable' | 'not-configured'

export interface ServiceHealth {
  name: string
  status: ServiceStatus
  /** How long its /health took to answer, in milliseconds */
  responseMs?: number
  details?: Record<string, unknown>
}

const TIMEOUT_MS = 2000
// A /health answer is a few hundred bytes; anything far bigger isn't one
const MAX_BODY = 64 * 1024

const time = z.string().max(40).nullable().catch(null)
const count = z.number().int().nonnegative().catch(0)

const eddnListener = z.object({
  healthy: z.boolean().catch(false),
  database: z.enum(['up', 'down']).catch('down'),
  lastMessageAt: time,
  messages: count,
  reconnects: count,
  queue: z
    .object({
      running: count,
      waiting: count,
      done: count,
      failed: count,
      dropped: count,
      maxWaiting: count,
      maxWaitingAt: time,
    })
    .catch({ running: 0, waiting: 0, done: 0, failed: 0, dropped: 0, maxWaiting: 0, maxWaitingAt: null }),
  rejections: z
    .record(z.string().max(64), count)
    .refine((r) => Object.keys(r).length <= 100)
    .catch({}),
})

const tickListener = z.object({
  healthy: z.boolean().catch(false),
  connectedAt: time,
  lastTickAt: time,
  ticksSaved: count,
  reconnects: count,
})

const guildBot = z.object({
  healthy: z.boolean().catch(false),
  user: z.string().max(64).nullable().catch(null),
})

const mcp = z.object({
  healthy: z.boolean().catch(false),
  api: z.enum(['up', 'down']).catch('down'),
  inFlight: count,
  requests: count,
  busy: count,
  limited: count,
})

export const SERVICES = { eddnListener, tickListener, guildBot, mcp } as const
export type ServiceKind = keyof typeof SERVICES

export interface ServiceCheck {
  name: string
  kind: ServiceKind
  /** The service's base URL; undefined when it isn't configured */
  base: string | undefined
  timeoutMs?: number
}

/** Ask one service's /health. */
export async function checkService({ name, kind, base, timeoutMs = TIMEOUT_MS }: ServiceCheck): Promise<ServiceHealth> {
  if (!base) return { name, status: 'not-configured' }
  const started = performance.now()
  try {
    const response = await fetch(new URL('health', base.endsWith('/') ? base : `${base}/`), {
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
      headers: { accept: 'application/json' },
    })
    const text = await response.text()
    const responseMs = Math.round(performance.now() - started)
    if (text.length > MAX_BODY) return { name, status: 'unreachable', responseMs }
    const parsed = SERVICES[kind].safeParse(JSON.parse(text))
    if (!parsed.success) return { name, status: 'unreachable', responseMs }
    const healthy = response.ok && parsed.data.healthy
    return { name, status: healthy ? 'up' : 'unhealthy', responseMs, details: parsed.data }
  } catch {
    // Refused, timed out, or not JSON: not a service we can read
    return { name, status: 'unreachable', responseMs: Math.round(performance.now() - started) }
  }
}
