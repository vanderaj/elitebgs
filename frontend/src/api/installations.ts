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

// Setting an installation's owner, for logged-in commanders (/frontend/installations): the site's
// own endpoint, not part of the public API. EDDN names an owner only when a conflict stakes it.

import { sitePath } from '@/api/base'

type Fetch = typeof fetch

export type SetOwnerResult = { ok: true; changed: boolean } | { ok: false; message: string }

/** Report `factionId` (one of the factions in the installation's system) as its owner */
export async function setInstallationOwner(
  installationId: string,
  factionId: string,
  fetchFn: Fetch = fetch,
): Promise<SetOwnerResult> {
  const response = await fetchFn(sitePath(`/frontend/installations/${encodeURIComponent(installationId)}/owner`), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ factionId }),
  })
  const body = (await response.json().catch(() => ({}))) as { result?: unknown; message?: unknown }
  if (response.ok) return { ok: true, changed: body.result === 'changed' }
  if (response.status === 401) return { ok: false, message: 'Log in again to set the owner.' }
  return { ok: false, message: typeof body.message === 'string' ? body.message : 'The owner could not be set.' }
}
