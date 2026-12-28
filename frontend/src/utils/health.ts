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

// Reading the services' health reports for the admin page: words for each status, the EDDN
// message rate between two reports, and the facts each service's card lists.

import type { ServiceHealth, ServiceStatus } from '@/api/admin'
import { formatAgo, formatCount } from '@/utils/bgs'

export const STATUS_TEXT: Readonly<Record<ServiceStatus, string>> = {
  up: 'Up',
  unhealthy: 'Unhealthy',
  unreachable: 'Not answering',
  'not-configured': 'Not configured',
}

export interface Fact {
  label: string
  value: string
}

/** A whole number from a report's details, or undefined when absent */
function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined
}

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

function ago(iso: string | undefined, now: number): string {
  return iso && !Number.isNaN(Date.parse(iso)) ? formatAgo(iso, now) : 'never'
}

/** "2 h 5 min", "3 d 4 h" */
export function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86400)
  const h = Math.floor((seconds % 86400) / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  if (d) return `${d} d ${h} h`
  if (h) return `${h} h ${m} min`
  return `${m} min`
}

/** The EDDN listener's messages per minute between two reports, or undefined without two */
export function messagesPerMinute(
  previous: { messages: number; at: number } | undefined,
  current: { messages: number; at: number },
): number | undefined {
  if (!previous || current.at <= previous.at || current.messages < previous.messages) return undefined
  return ((current.messages - previous.messages) / (current.at - previous.at)) * 60_000
}

/** The EDDN listener's message count, for the rate */
export function messageCount(service: ServiceHealth): number | undefined {
  return num(service.details?.messages)
}

/** What a service's card lists, from its report */
export function factsOf(service: ServiceHealth, now = Date.now()): Fact[] {
  const facts: Fact[] = []
  // No report: nothing is known but how long it was given
  if (!service.details) {
    if (service.responseMs !== undefined) facts.push({ label: 'No answer after', value: `${service.responseMs} ms` })
    return facts
  }
  const d = service.details
  const add = (label: string, value: string | undefined) => {
    if (value !== undefined) facts.push({ label, value })
  }
  switch (service.name) {
    case 'Backend': {
      add('Database', str(d.database))
      add('Redis cache', str(d.redis))
      add('Version', str(d.version))
      const uptime = num(d.uptimeSeconds)
      add('Running for', uptime === undefined ? undefined : formatUptime(uptime))
      const sessions = num(d.signedInSessions)
      add('Signed in now', sessions === undefined ? undefined : formatCount(sessions))
      break
    }
    case 'EDDN listener': {
      add('Database', str(d.database))
      add('Last message', ago(str(d.lastMessageAt), now))
      const messages = num(d.messages)
      add('Messages since start', messages === undefined ? undefined : formatCount(messages))
      const reconnects = num(d.reconnects)
      add('Reconnects', reconnects === undefined ? undefined : formatCount(reconnects))
      break
    }
    case 'Tick listener': {
      add('Connected', ago(str(d.connectedAt), now))
      add('Last tick', ago(str(d.lastTickAt), now))
      const saved = num(d.ticksSaved)
      add('Ticks saved since start', saved === undefined ? undefined : formatCount(saved))
      const reconnects = num(d.reconnects)
      add('Reconnects', reconnects === undefined ? undefined : formatCount(reconnects))
      break
    }
    case 'Guild bot':
      add('Discord user', str(d.user) ?? 'not logged in')
      break
    case 'MCP server': {
      add('Elite BGS API', str(d.api))
      const requests = num(d.requests)
      add('Requests since start', requests === undefined ? undefined : formatCount(requests))
      const limited = num(d.limited)
      add('Refused, over the rate limit', limited === undefined ? undefined : formatCount(limited))
      const busy = num(d.busy)
      add('Refused, too busy', busy === undefined ? undefined : formatCount(busy))
      break
    }
  }
  if (service.responseMs !== undefined && service.name !== 'Backend') add('Answered in', `${service.responseMs} ms`)
  return facts
}

export interface QueueStats {
  running: number
  waiting: number
  done: number
  failed: number
  dropped: number
  /** The most that have waited at once since start, and when; absent from a listener too old to report it */
  maxWaiting?: number
  maxWaitingAt?: string
}

/** The EDDN listener's queue, or undefined when it didn't report one */
export function queueOf(service: ServiceHealth): QueueStats | undefined {
  const q = obj(service.details?.queue)
  const [running, waiting, done, failed, dropped] = [q.running, q.waiting, q.done, q.failed, q.dropped].map(num)
  if (running === undefined || waiting === undefined || done === undefined) return undefined
  if (failed === undefined || dropped === undefined) return undefined
  const maxWaiting = num(q.maxWaiting)
  const maxWaitingAt = typeof q.maxWaitingAt === 'string' ? q.maxWaitingAt : undefined
  return {
    running,
    waiting,
    done,
    failed,
    dropped,
    ...(maxWaiting === undefined ? {} : { maxWaiting }),
    ...(maxWaitingAt === undefined ? {} : { maxWaitingAt }),
  }
}

/** The EDDN listener's rejections by reason, most first */
export function rejectionsOf(service: ServiceHealth): { reason: string; count: number }[] {
  return Object.entries(obj(service.details?.rejections))
    .flatMap(([reason, count]) => {
      const n = num(count)
      return n === undefined ? [] : [{ reason, count: n }]
    })
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason))
}
