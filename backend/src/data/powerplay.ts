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

// Queries for the PowerPlay Boom lists: systems whose controlling faction is in a Boom, either
// unoccupied within reach of a power's supporting systems (to acquire), or controlled by the
// power (to reinforce).

import { sql, type SqlBool } from 'kysely'

import type { ActiveState, FactionId, PowerplayConflictProgress, SystemId } from '@elitebgs/db'

import { db } from '../db.ts'
import {
  BOOM,
  BOOM_COMPANIONS,
  CONTROL_STATES,
  FORTIFIED_RANGE,
  STRONGHOLD_RANGE,
  type ControlState,
} from '../modules/bgs/powerplay.ts'

/** A system on a Boom list, with its controlling faction's standing there. */
export interface BoomSystem {
  _id: SystemId
  name: string
  controlling_faction: { _id: FactionId; name: string }
  influence: number | null
  active_states: ActiveState[]
  /** when the controlling faction's states were last reported */
  updated_at: Date | null
  /** when the system's PowerPlay values were last reported */
  powerplay_updated_at: Date | null
}

export interface BoomAcquisition extends BoomSystem {
  conflict_progress: PowerplayConflictProgress[]
  /** the nearest of the power's systems that supports acquiring this one */
  supporting: { _id: SystemId; name: string; state: 'fortified' | 'stronghold'; distance: number }
}

export interface BoomReinforcement extends BoomSystem {
  state: ControlState
  control_progress: number | null
  reinforcement: number | null
  undermining: number | null
}

/** Whether the controlling faction's presence `p` is in a Boom with nothing else but its companions. */
function inBoom(): ReturnType<typeof sql<SqlBool>> {
  return sql<SqlBool>`(p.active_states @> ${JSON.stringify([{ state: BOOM }])}::jsonb
    and not exists (
      select 1 from jsonb_array_elements(p.active_states) e
      where e->>'state' <> all (${sql.val([BOOM, ...BOOM_COMPANIONS])}::text[])
    ))`
}

/**
 * Unoccupied systems in a Boom within reach of one of the power's Fortified (FORTIFIED_RANGE) or
 * Stronghold (STRONGHOLD_RANGE) systems, nearest supporting system first.
 */
export async function findBoomAcquisitions(power: string): Promise<BoomAcquisition[]> {
  const square = (range: number) => range * range
  const result = await sql<{
    _id: SystemId
    name: string
    faction_id: FactionId
    faction_name: string
    influence: number | null
    active_states: ActiveState[]
    updated_at: Date | null
    powerplay_updated_at: Date | null
    conflict_progress: PowerplayConflictProgress[]
    supporting_id: SystemId
    supporting_name: string
    supporting_state: 'fortified' | 'stronghold'
    distance: number
  }>`
    with support as (
      select _id, name, x, y, z, powerplay_state from systems
      where controlling_power = ${power} and powerplay_state in ('fortified', 'stronghold')
    )
    select t._id, t.name, f._id as faction_id, f.name as faction_name, p.influence, p.active_states,
      p.updated_at, t.powerplay_updated_at, t.powerplay_conflict_progress as conflict_progress,
      s._id as supporting_id, s.name as supporting_name, s.powerplay_state as supporting_state, s.distance
    from systems t
    join faction_presence p on p.system_id = t._id and p.faction_id = t.controlling_minor_faction_id
    join factions f on f._id = p.faction_id
    join lateral (
      select s._id, s.name, s.powerplay_state,
        sqrt(power(t.x - s.x, 2) + power(t.y - s.y, 2) + power(t.z - s.z, 2)) as distance
      from support s
      -- A box first, which is cheap, then the sphere for each kind of system
      where s.x between t.x - ${STRONGHOLD_RANGE} and t.x + ${STRONGHOLD_RANGE}
        and s.y between t.y - ${STRONGHOLD_RANGE} and t.y + ${STRONGHOLD_RANGE}
        and s.z between t.z - ${STRONGHOLD_RANGE} and t.z + ${STRONGHOLD_RANGE}
        and power(t.x - s.x, 2) + power(t.y - s.y, 2) + power(t.z - s.z, 2) <= case s.powerplay_state
          when 'fortified' then ${square(FORTIFIED_RANGE)}::float8 else ${square(STRONGHOLD_RANGE)}::float8 end
      order by distance, s._id
      limit 1
    ) s on true
    where t.powerplay_state = 'unoccupied' and ${inBoom()}
    order by s.distance, t.name, t._id
  `.execute(db)
  return result.rows.map((row) => ({
    _id: row._id,
    name: row.name,
    controlling_faction: { _id: row.faction_id, name: row.faction_name },
    influence: row.influence,
    active_states: row.active_states,
    updated_at: row.updated_at,
    powerplay_updated_at: row.powerplay_updated_at,
    conflict_progress: row.conflict_progress,
    supporting: {
      _id: row.supporting_id,
      name: row.supporting_name,
      state: row.supporting_state,
      distance: Math.round(row.distance * 100) / 100,
    },
  }))
}

/** The power's Exploited, Fortified and Stronghold systems in a Boom, in that order, then by name. */
export async function findBoomReinforcements(power: string): Promise<BoomReinforcement[]> {
  const rows = await db
    .selectFrom('systems as t')
    .innerJoin('faction_presence as p', (join) =>
      join.onRef('p.system_id', '=', 't._id').onRef('p.faction_id', '=', 't.controlling_minor_faction_id'),
    )
    .innerJoin('factions as f', 'f._id', 'p.faction_id')
    .select([
      't._id',
      't.name',
      't.powerplay_state as state',
      't.powerplay_control_progress as control_progress',
      't.powerplay_reinforcement as reinforcement',
      't.powerplay_undermining as undermining',
      't.powerplay_updated_at',
      'f._id as faction_id',
      'f.name as faction_name',
      'p.influence',
      'p.active_states',
      'p.updated_at',
    ])
    .where('t.controlling_power', '=', power)
    .where('t.powerplay_state', 'in', CONTROL_STATES)
    .where(inBoom())
    .orderBy(sql`array_position(${sql.val([...CONTROL_STATES])}::text[], t.powerplay_state)`)
    .orderBy('t.name')
    .orderBy('t._id')
    .execute()
  return rows.map((row) => ({
    _id: row._id,
    name: row.name,
    state: row.state as ControlState,
    controlling_faction: { _id: row.faction_id, name: row.faction_name },
    influence: row.influence,
    active_states: row.active_states,
    updated_at: row.updated_at,
    powerplay_updated_at: row.powerplay_updated_at,
    control_progress: row.control_progress,
    reinforcement: row.reinforcement,
    undermining: row.undermining,
  }))
}
