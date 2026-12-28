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

// The health of every service: in full for the admin page, and as the status summary that
// anyone may read from the public API (no versions, session counts, queues or rejections).

import { config } from '../../config.ts'
import { countSignedInSessions, databaseIsUp } from '../../data/sessions.ts'
import { version } from '../../version.ts'
import { objCache } from '../utilities/rediscache.ts'

import { checkService, type ServiceHealth, type ServiceStatus } from './services.ts'

export interface HealthReport {
  checkedAt: string
  services: ServiceHealth[]
}

/** Every service's health, the backend's own first, with all the details each reports. */
export async function healthReport(): Promise<HealthReport> {
  const [database, ...services] = await Promise.all([
    databaseIsUp(),
    checkService({ name: 'EDDN listener', kind: 'eddnListener', base: config.services.eddnListener }),
    checkService({ name: 'Tick listener', kind: 'tickListener', base: config.services.tickListener }),
    checkService({ name: 'Guild bot', kind: 'guildBot', base: config.guildBot.url }),
    checkService({ name: 'MCP server', kind: 'mcp', base: config.services.mcp }),
  ])
  // Only asked of a database that answers, so a down one doesn't hold the page up
  const sessions = database ? await countSignedInSessions().catch(() => null) : null
  const backend: ServiceHealth = {
    name: 'Backend',
    status: database ? 'up' : 'unhealthy',
    details: {
      database: database ? 'up' : 'down',
      redis: objCache().status(),
      version,
      uptimeSeconds: Math.round(process.uptime()),
      signedInSessions: sessions,
    },
  }
  return { checkedAt: new Date().toISOString(), services: [backend, ...services] }
}

/** The public summary: each service's status, and when the last EDDN message and tick arrived. */
export interface PublicHealth {
  checkedAt: string
  /** up when every configured service is up */
  status: 'up' | 'degraded'
  services: { name: string; status: ServiceStatus }[]
  lastEddnMessageAt: string | null
  lastTickAt: string | null
}

/** A time a service reported, or null. */
function reportedTime(service: ServiceHealth | undefined, key: string): string | null {
  const value = service?.details?.[key]
  return typeof value === 'string' ? value : null
}

/** Only what the public may see of a full report. */
export function publicHealth(report: HealthReport): PublicHealth {
  const byName = new Map(report.services.map((s) => [s.name, s]))
  const configured = report.services.filter((s) => s.status !== 'not-configured')
  return {
    checkedAt: report.checkedAt,
    status: configured.every((s) => s.status === 'up') ? 'up' : 'degraded',
    services: report.services.map(({ name, status }) => ({ name, status })),
    lastEddnMessageAt: reportedTime(byName.get('EDDN listener'), 'lastMessageAt'),
    lastTickAt: reportedTime(byName.get('Tick listener'), 'lastTickAt'),
  }
}

// Anyone may ask, so the services are asked at most once in this long, however many ask
const PUBLIC_TTL_MS = 30_000
let cached: { at: number; health: Promise<PublicHealth> } | null = null

/** The public summary, from a report at most 30 seconds old; one report at a time. */
export function cachedPublicHealth(now = Date.now()): Promise<PublicHealth> {
  if (!cached || now - cached.at >= PUBLIC_TTL_MS) {
    const health = healthReport().then(publicHealth)
    cached = { at: now, health }
    // A failed report isn't kept: the next request tries again
    health.catch(() => {
      if (cached?.health === health) cached = null
    })
  }
  return cached.health
}

/** Forget the cached summary (tests). */
export function clearPublicHealth(): void {
  cached = null
}
