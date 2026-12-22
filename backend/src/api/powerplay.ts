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

// GET /powerplay/boom-acquisitions and /powerplay/boom-reinforcements: systems in a Boom that a
// power could acquire or should reinforce, where trade and mining pay best.

import { BadRequestError } from '@elitebgs/service'

import {
  findBoomAcquisitions,
  findBoomReinforcements,
  type BoomAcquisition,
  type BoomReinforcement,
  type BoomSystem,
} from '../data/powerplay.ts'
import {
  CONFLICT_THRESHOLD,
  FORTIFIED_RANGE,
  STRONGHOLD_RANGE,
  cycleStart,
  isPower,
  type Power,
} from '../modules/bgs/powerplay.ts'

import type { ApiQuery } from './query.ts'

/** What both lists share: the power, and when this week's PowerPlay cycle began. */
interface BoomList<T> {
  power: Power
  cycleStart: Date
  systems: T[]
}

export interface BoomAcquisitions extends BoomList<Record<string, unknown>> {
  fortifiedRange: number
  strongholdRange: number
}

export type BoomReinforcements = BoomList<Record<string, unknown>>

function powerOf(q: ApiQuery): Power {
  // The OpenAPI validator checks the name; this narrows it
  if (!isPower(q.power)) throw new BadRequestError('Add power: one of the PowerPlay powers')
  return q.power
}

/** The fields both lists share, leaving out those that are null (as the API does elsewhere). */
function systemDoc(system: BoomSystem): Record<string, unknown> {
  const doc: Record<string, unknown> = {
    _id: system._id,
    name: system.name,
    controlling_faction: system.controlling_faction,
    active_states: system.active_states,
  }
  if (system.influence !== null) doc.influence = system.influence
  if (system.updated_at !== null) doc.updated_at = system.updated_at
  if (system.powerplay_updated_at !== null) doc.powerplay_updated_at = system.powerplay_updated_at
  return doc
}

function acquisitionDoc(system: BoomAcquisition, power: Power): Record<string, unknown> {
  const contenders = system.conflict_progress.filter((p) => p.progress >= CONFLICT_THRESHOLD)
  return {
    ...systemDoc(system),
    supporting: system.supporting,
    progress: system.conflict_progress.find((p) => p.power === power)?.progress ?? 0,
    contested: contenders.length >= 2,
    conflict_progress: system.conflict_progress,
  }
}

function reinforcementDoc(system: BoomReinforcement): Record<string, unknown> {
  const doc: Record<string, unknown> = { ...systemDoc(system), state: system.state }
  if (system.control_progress !== null) doc.control_progress = system.control_progress
  if (system.reinforcement !== null) doc.reinforcement = system.reinforcement
  if (system.undermining !== null) doc.undermining = system.undermining
  return doc
}

/** Unoccupied systems in a Boom that `power` could acquire, nearest supporting system first. */
export async function listBoomAcquisitions(q: ApiQuery): Promise<BoomAcquisitions> {
  const power = powerOf(q)
  const systems = await findBoomAcquisitions(power)
  return {
    power,
    cycleStart: cycleStart(new Date()),
    fortifiedRange: FORTIFIED_RANGE,
    strongholdRange: STRONGHOLD_RANGE,
    systems: systems.map((system) => acquisitionDoc(system, power)),
  }
}

/** The systems `power` controls that are in a Boom: Exploited, then Fortified, then Stronghold. */
export async function listBoomReinforcements(q: ApiQuery): Promise<BoomReinforcements> {
  const power = powerOf(q)
  const systems = await findBoomReinforcements(power)
  return { power, cycleStart: cycleStart(new Date()), systems: systems.map(reinforcementDoc) }
}
