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

// Messages the listener ignores on purpose, and the counts /health and the importer report.

/**
 * An EDDN message the listener deliberately ignores (old or unknown software, fleet
 * carriers, non-BGS factions...). Expected and frequent, so counted rather than reported.
 */
export class MessageRejected extends Error {
  readonly reason: string

  constructor(reason: string, message: string) {
    super(message)
    this.name = 'MessageRejected'
    this.reason = reason
  }
}

/** Where a colonisation construction site is, as its message gave it (unchecked). */
export interface ConstructionSite {
  marketId: number | undefined
  systemAddress: number | undefined
  name: string | undefined
}

/**
 * A colonisation construction site (depot, colonisation ship): gone once the station is
 * built, so never stored. Carries the site for the MarketID trial (does a finished station
 * keep its construction site's market id?), which the journal logs.
 */
export class ConstructionSiteRejected extends MessageRejected {
  readonly site: ConstructionSite

  constructor(site: ConstructionSite) {
    super('construction-site', 'Message from a colonisation construction site')
    this.site = site
  }
}

/** Rejections since startup, by reason (shown by the listener's /health endpoint). */
export const rejections: Record<string, number> = {}
/** Messages that failed with an unexpected error (not a rejection); the importer reports it. */
export const failures = { count: 0 }

export function countRejection(reason: string): void {
  rejections[reason] = (rejections[reason] ?? 0) + 1
}
