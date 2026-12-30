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

// Module display names, apart from the API so they can be used (and tested) without the
// database.

/** The parts of a module its display name is built from. */
export interface ModuleNameParts {
  symbol: string
  name: string | null
  mount: string | null
  guidance: string | null
  ship: string | null
  size: number | null
  rating: string | null
}

const SIZE_GRADE = /^[0-8]$/

/**
 * A module's name as the game's outfitting shows it: size and rating before the name ("5A
 * Frame Shift Drive"), mount and guidance after a weapon's ("2F Burst Laser (Gimballed)"),
 * and the ship before its armour ("Sidewinder Lightweight Alloy"). The symbol when it has no
 * name.
 */
export function moduleDisplayName(module: ModuleNameParts): string {
  if (!module.name) return module.symbol
  if (module.ship && module.symbol.includes('_armour_')) return `${module.ship} ${module.name}`
  const grade =
    module.size !== null && SIZE_GRADE.test(String(module.size)) && module.rating
      ? `${String(module.size)}${module.rating} `
      : ''
  const mount = [module.mount, module.guidance].filter(Boolean).join(', ')
  return `${grade}${module.name}${mount ? ` (${mount})` : ''}`
}
