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

// PowerPlay: the weekly cycle, and a system's PowerPlay values in words

import type { Power, SystemPowerplay } from '@/api/client'
import { formatCount, formatInfluence } from '@/utils/bgs'

// Every power, as a record so the compiler insists on each one the API knows, and no others
const POWER_KEYS: Record<Power, true> = {
  'A. Lavigny-Duval': true,
  'Aisling Duval': true,
  'Archon Delaine': true,
  'Denton Patreus': true,
  'Edmund Mahon': true,
  'Felicia Winters': true,
  'Jerome Archer': true,
  'Li Yong-Rui': true,
  'Nakato Kaine': true,
  'Pranav Antal': true,
  'Yuri Grom': true,
  'Zemina Torval': true,
}

/** The PowerPlay powers, by name */
export const POWERS = (Object.keys(POWER_KEYS) as Power[]).sort((a, b) => a.localeCompare(b))

export function isPower(value: unknown): value is Power {
  return typeof value === 'string' && Object.hasOwn(POWER_KEYS, value)
}

/** The progress that starts an acquisition conflict (36,000 of the 120,000 control points) */
export const CONFLICT_THRESHOLD = 0.3

/** PowerPlay states and control change weekly, on Thursdays at 07:00 UTC */
export function cycleStart(now: number = Date.now()): number {
  const date = new Date(now)
  // Days back to Thursday (getUTCDay: Sunday 0 ... Thursday 4)
  const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - ((date.getUTCDay() + 3) % 7), 7)
  return start > now ? start - 7 * 24 * 60 * 60 * 1000 : start
}

/** Whether these values were reported before the current cycle began, so may be out of date */
export function beforeThisCycle(powerplay: SystemPowerplay, now: number = Date.now()): boolean {
  return Date.parse(powerplay.updated_at) < cycleStart(now)
}

/** The powers past the conflict threshold in an unoccupied system: two or more make it contested */
export function contenders(powerplay: SystemPowerplay): SystemPowerplay['conflict_progress'] {
  return powerplay.conflict_progress.filter((p) => p.progress >= CONFLICT_THRESHOLD)
}

const STATE_NAMES: Record<string, string> = {
  exploited: 'Exploited',
  fortified: 'Fortified',
  stronghold: 'Stronghold',
  unoccupied: 'Unoccupied',
}

/** A PowerPlay state's display name ("stronghold" -> "Stronghold") */
export function powerplayStateName(state: string | undefined): string {
  if (!state) return 'None'
  return STATE_NAMES[state] ?? state.replace(/^./, (c) => c.toUpperCase())
}

/** "Edmund Mahon (Stronghold)", "Unoccupied, contested", "None", or undefined without a report */
export function powerplaySummary(powerplay: SystemPowerplay | undefined): string | undefined {
  if (!powerplay) return undefined
  if (powerplay.controlling_power) {
    return `${powerplay.controlling_power} (${powerplayStateName(powerplay.state)})`
  }
  if (powerplay.state === 'unoccupied')
    return contenders(powerplay).length >= 2 ? 'Unoccupied, contested' : 'Unoccupied'
  return powerplayStateName(powerplay.state)
}

/** Tooltip lines: the cycle's totals or each power's acquisition progress, and a warning when old */
export function powerplayDetails(powerplay: SystemPowerplay | undefined, now: number = Date.now()): string | undefined {
  if (!powerplay) return undefined
  const lines: string[] = []
  if (powerplay.reinforcement !== undefined || powerplay.undermining !== undefined) {
    lines.push(
      `Reinforcement ${formatCount(powerplay.reinforcement ?? 0)}, undermining ${formatCount(powerplay.undermining ?? 0)}`,
    )
  }
  const progress = [...powerplay.conflict_progress].sort((a, b) => b.progress - a.progress)
  if (progress.length) {
    lines.push(`Acquisition: ${progress.map((p) => `${p.power} ${formatInfluence(p.progress)}`).join(', ')}`)
  }
  if (beforeThisCycle(powerplay, now)) lines.push('Reported before this week’s cycle began (Thursday 07:00 UTC)')
  return lines.length ? lines.join('\n') : undefined
}

/** Whether a time (ISO) is before the cycle that began at `cycleStart` (ISO); false when unknown */
export function beforeCycle(time: string | undefined, cycleStart: string): boolean {
  return time !== undefined && Date.parse(time) < Date.parse(cycleStart)
}

/** The order of control types on the reinforcement list: the easiest to lose first */
export const CONTROL_ORDER: Record<'exploited' | 'fortified' | 'stronghold', number> = {
  exploited: 0,
  fortified: 1,
  stronghold: 2,
}
