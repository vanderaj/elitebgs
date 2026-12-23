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

import type { Faction, System } from '@/api/client'
import type { PresenceRow } from '@/components/bgs/PresenceTable.vue'
import type { NameKind } from '@/stores/gameNames'
import { isNativeFaction } from '@/utils/native'

type NameOf = (kind: NameKind, value: string | null | undefined) => string

// The rows of a faction's systems table. Whether it controls a system comes from the system's
// details, so it is only known when the faction was fetched with systemDetails.
export function factionRows(faction: Faction, name: NameOf): PresenceRow[] {
  return (faction.faction_presence ?? []).map((p) => ({
    id: p.system_id,
    name: p.system_name,
    controlling: p.system_details?.controlling_minor_faction_id === faction._id,
    native: isNativeFaction(faction.name, p.system_name),
    influence: p.influence,
    state: name('state', p.state),
    stateId: p.state ?? undefined,
    happiness: name('happiness', p.happiness),
    active: p.active_states,
    pending: p.pending_states,
    recovering: p.recovering_states,
    population: p.system_details?.population,
    updated: p.updated_at,
  }))
}

// The rows of a system's factions table; needs the system fetched with factionDetails
export function systemRows(system: System, name: NameOf): PresenceRow[] {
  return (system.factions ?? []).flatMap((f) => {
    const details = f.faction_details
    const p = details?.faction_presence
    if (!details || !p) return []
    return [
      {
        id: f.faction_id,
        name: f.name,
        controlling: f.faction_id === system.controlling_minor_faction_id,
        native: isNativeFaction(f.name, system.name),
        ...(f.assets === undefined ? {} : { assets: f.assets }),
        // Each faction's own government and allegiance (upstream #65)
        government: name('government', details.government),
        governmentId: details.government,
        allegiance: name('superpower', details.allegiance),
        influence: p.influence,
        state: name('state', p.state),
        stateId: p.state ?? undefined,
        happiness: name('happiness', p.happiness),
        active: p.active_states,
        pending: p.pending_states,
        recovering: p.recovering_states,
        updated: p.updated_at,
      },
    ]
  })
}
