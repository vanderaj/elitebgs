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

// The site's own login endpoints (/auth/*). They are not part of the public API, so they are
// not in the OpenAPI spec.

export type Access = 'NORMAL' | 'BANNED' | 'ADMIN'

export interface AuthUser {
  _id: string
  id: string
  username: string
  avatar?: string
  access: Access
}

type Fetch = typeof fetch

export const fetchAuthenticated = async (fetchFn: Fetch = fetch): Promise<boolean> => {
  const response = await fetchFn('/auth/check')
  return response.ok && (await response.json()) === true
}

const isAuthUser = (value: unknown): value is AuthUser =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as AuthUser).id === 'string' &&
  typeof (value as AuthUser).username === 'string'

// The logged-in user, or null (the endpoint answers {} when nobody is logged in)
export const fetchAuthUser = async (fetchFn: Fetch = fetch): Promise<AuthUser | null> => {
  const response = await fetchFn('/auth/user')
  if (!response.ok) return null
  const body: unknown = await response.json()
  return isAuthUser(body) ? body : null
}

export const loginUrl = '/auth/discord'
export const logoutUrl = '/auth/logout'
