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

// Links to the same system or station on other community sites (upstream #373). They go by the
// game's own unique ids (a system's id64, a station's market ID), so names shared by several
// systems can't send anyone to the wrong one. Only sites whose URL format has been checked.

export interface ExternalLink {
  site: string
  href: string
}

// The game's ids are whole numbers; anything else gets no link
function isGameId(id: string | null | undefined): id is string {
  return typeof id === 'string' && /^\d{1,20}$/.test(id)
}

export function systemLinks(systemAddress: string | null | undefined): ExternalLink[] {
  return isGameId(systemAddress)
    ? [
        // EDSM redirects this to its own page for the system
        { site: 'EDSM', href: `https://www.edsm.net/en/system?systemID64=${systemAddress}` },
        { site: 'Inara', href: `https://inara.cz/elite/starsystem/?search=${systemAddress}` },
        { site: 'Spansh', href: `https://spansh.co.uk/system/${systemAddress}` },
      ]
    : []
}

export function stationLinks(marketId: string | null | undefined): ExternalLink[] {
  return isGameId(marketId)
    ? [
        { site: 'Inara', href: `https://inara.cz/elite/station/?search=${marketId}` },
        { site: 'Spansh', href: `https://spansh.co.uk/station/${marketId}` },
      ]
    : []
}

// Factions have no game id in the journal: Inara finds them by name, which is unique
export function factionLinks(name: string | null | undefined): ExternalLink[] {
  return name
    ? [{ site: 'Inara', href: `https://inara.cz/elite/minorfaction/?search=${encodeURIComponent(name)}` }]
    : []
}
