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

// PowerPlay rules for the Boom lists: the powers, the reach of supporting systems, and which
// controlling-faction states count as a Boom. From the PowerPlay reference card
// (https://heatmap.sotl.org.uk/powers/refcard) and the game's weekly cycle.

/** The PowerPlay powers, as the game spells them. */
export const POWERS = [
  'A. Lavigny-Duval',
  'Aisling Duval',
  'Archon Delaine',
  'Denton Patreus',
  'Edmund Mahon',
  'Felicia Winters',
  'Jerome Archer',
  'Li Yong-Rui',
  'Nakato Kaine',
  'Pranav Antal',
  'Yuri Grom',
  'Zemina Torval',
] as const

export type Power = (typeof POWERS)[number]

export function isPower(value: unknown): value is Power {
  return typeof value === 'string' && (POWERS as readonly string[]).includes(value)
}

/** How far a power's Fortified and Stronghold systems support acquiring a system, in light years. */
export const FORTIFIED_RANGE = 20
export const STRONGHOLD_RANGE = 30

/** The control types in the order the reinforcement list shows them: easiest to lose first. */
export const CONTROL_STATES = ['exploited', 'fortified', 'stronghold'] as const

export type ControlState = (typeof CONTROL_STATES)[number]

/**
 * A Boom for these lists: the controlling faction has Boom active, and nothing else active but
 * Expansion and Civil Liberty, which don't get in the way of trade and mining.
 */
export const BOOM = 'boom'
export const BOOM_COMPANIONS = ['expansion', 'civilliberty'] as const

/** The share of the points to acquire a system at which a power starts a conflict for it. */
export const CONFLICT_THRESHOLD = 0.3

/** When the PowerPlay week that contains `now` began: the latest Thursday 07:00 UTC. */
export function cycleStart(now: Date): Date {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 7))
  // Thursday is day 4
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 3) % 7))
  if (start > now) start.setUTCDate(start.getUTCDate() - 7)
  return start
}
