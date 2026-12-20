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

import type { App } from 'vue'
import { browserConfig } from '@/config'

// Crash reporting, only when VUE_APP_BUGSNAG_ENABLED=true at build time. Loaded on demand so
// the default build doesn't carry it.
export const installBugsnag = async (app: App) => {
  const { enabled, apiKey } = browserConfig.bugsnag
  if (!enabled || !apiKey) return
  const [{ default: Bugsnag }, { default: BugsnagPluginVue }] = await Promise.all([
    import('@bugsnag/js'),
    import('@bugsnag/plugin-vue'),
  ])
  Bugsnag.start({ apiKey, plugins: [new BugsnagPluginVue()] })
  Bugsnag.getPlugin('vue')?.installVueErrorHandler(app)
}
