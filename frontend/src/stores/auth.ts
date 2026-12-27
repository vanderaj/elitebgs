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

import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { Power } from '@/api/client'
import {
  type AuthUser,
  deleteAccount as deleteAccountApi,
  fetchAuthUser,
  hideSystems,
  logout as logoutApi,
  monitor,
  type MonitorKind,
  pledge,
  saveSquadron,
  type SquadronChoice,
  unmonitor,
} from '@/api/auth'

export const useAuthStore = defineStore('auth', () => {
  const user = ref<AuthUser | null>(null)
  const loaded = ref(false)

  const authenticated = computed(() => user.value !== null)
  const isAdmin = computed(() => user.value?.access === 'ADMIN')

  const load = async () => {
    try {
      user.value = await fetchAuthUser()
    } catch {
      user.value = null
    } finally {
      loaded.value = true
    }
  }

  const isMonitored = (kind: MonitorKind, id: string) => user.value?.[kind]?.some((entity) => entity.id === id) ?? false

  // Start or stop monitoring, then reload the user so every page sees the new list. Answers
  // whether the server accepted the change.
  const setMonitored = async (kind: MonitorKind, id: string, on: boolean) => {
    const ok = await (on ? monitor(kind, id) : unmonitor(kind, id)).catch(() => false)
    await load()
    return ok
  }

  // The systems the user hides of a faction they monitor (none for one they don't)
  const hiddenSystems = (factionId: string): string[] =>
    user.value?.factions?.find((f) => f.id === factionId)?.hidden_systems ?? []

  // Replace that list, then reload the user so every page sees it. Answers whether it worked.
  const setHiddenSystems = async (factionId: string, systemIds: string[]) => {
    const ok = await hideSystems(factionId, systemIds).catch(() => false)
    await load()
    return ok
  }

  // The power the user has pledged to, or null
  const power = computed(() => user.value?.power ?? null)

  // Pledge to a power (or to none), then reload the user. Answers whether it worked.
  const setPower = async (next: Power | null) => {
    const ok = await pledge(next).catch(() => false)
    await load()
    return ok
  }

  // The squadron's factions: the primary one (or null), the other supported ones, and enemies
  const squadron = computed(() => {
    const supported = user.value?.supported_factions ?? []
    return {
      primary: supported.find((f) => f.primary) ?? null,
      supported: supported.filter((f) => !f.primary),
      enemies: user.value?.enemy_factions ?? [],
    }
  })

  // Which side of the squadron a faction is on, if either
  const squadronSide = (id: string): 'primary' | 'supported' | 'enemy' | null => {
    if (squadron.value.primary?.id === id) return 'primary'
    if (squadron.value.supported.some((f) => f.id === id)) return 'supported'
    if (squadron.value.enemies.some((f) => f.id === id)) return 'enemy'
    return null
  }

  // Replace the squadron's lists, then reload the user. Answers whether it worked.
  const setSquadron = async (choice: SquadronChoice) => {
    const ok = await saveSquadron(choice).catch(() => false)
    await load()
    return ok
  }

  const isBanned = computed(() => user.value?.access === 'BANNED')

  // Deletes the logged-in user's account; the server logs them out. Answers whether it worked.
  const deleteAccount = async () => {
    if (!user.value) return false
    const ok = await deleteAccountApi(user.value._id).catch(() => false)
    if (ok) user.value = null
    return ok
  }

  // Logs out; the server starts a fresh session. Answers whether it worked.
  const logout = async () => {
    const ok = await logoutApi().catch(() => false)
    if (ok) user.value = null
    return ok
  }

  return {
    user,
    loaded,
    authenticated,
    isAdmin,
    isBanned,
    load,
    isMonitored,
    setMonitored,
    hiddenSystems,
    setHiddenSystems,
    power,
    setPower,
    squadron,
    squadronSide,
    setSquadron,
    deleteAccount,
    logout,
  }
})
