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

// Whether a faction is native to a system, so it can't be forced out by Retreat. No journal event
// or EDDN schema says where a faction is native, and the Spansh dumps don't either, so this goes
// by the faction's name: a native faction is named after its system ("Uniting Arque" in Arque).
// The few natives named otherwise are listed by hand.

// System name (lower case) → native factions (lower case) whose names don't include it
const NAMED_OTHERWISE: Readonly<Record<string, readonly string[]>> = {
  carcosa: ['the nameless'],
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** The faction's name contains the system's as whole words, or it is a known exception. */
export function isNativeFaction(faction: string, system: string): boolean {
  const f = faction.trim().toLowerCase()
  const s = system.trim().toLowerCase()
  if (!f || !s) return false
  if (NAMED_OTHERWISE[s]?.includes(f)) return true
  // Whole words: Sol's natives, not "Solaris Industries"; names with digits ("LHS 3447") too
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escape(s)}($|[^\\p{L}\\p{N}])`, 'u').test(f)
}
