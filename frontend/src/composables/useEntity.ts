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

import { type MaybeRefOrGetter, ref, shallowRef, toValue, watch } from 'vue'

const OBJECT_ID = /^[0-9a-f]{24}$/i

export type LoadState = 'loading' | 'loaded' | 'not-found' | 'failed'

// Load one system, faction or station by id, again whenever the id changes (a link from one
// detail page to another reuses the page). The fetcher answers the entity, null when there is
// no such entity, or throws when the request fails. Only the latest request's answer is kept.
export function useEntity<T>(id: MaybeRefOrGetter<string>, fetcher: (id: string) => Promise<T | null>) {
  const entity = shallowRef<T | null>(null)
  const state = ref<LoadState>('loading')
  let latest = 0

  const load = async () => {
    const request = ++latest
    // Records are addressed by 24-hex-digit record ids: anything else can't exist, so don't ask
    const current = toValue(id)
    if (!OBJECT_ID.test(current)) {
      entity.value = null
      state.value = 'not-found'
      return
    }
    state.value = 'loading'
    try {
      const found = await fetcher(current)
      if (request !== latest) return
      entity.value = found
      state.value = found ? 'loaded' : 'not-found'
    } catch {
      if (request !== latest) return
      entity.value = null
      state.value = 'failed'
    }
  }

  watch(() => toValue(id), load, { immediate: true })

  return { entity, state, reload: load }
}
