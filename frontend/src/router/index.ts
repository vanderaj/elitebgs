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

import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import { browserConfig } from '@/config'
import MainLayout from '@/layouts/MainLayout.vue'
import HomePage from '@/pages/HomePage.vue'

// Pages still to be ported from the Vue 2 site (legacy/) show a placeholder. Route names and
// paths are the old ones, so links keep working as pages arrive.
const notPorted = () => import('@/pages/NotPortedPage.vue')

const page = (path: string, name: string): RouteRecordRaw => ({ path, name, component: notPorted })

export const routes: RouteRecordRaw[] = [
  {
    path: '/',
    component: MainLayout,
    children: [
      { path: '', name: 'home', component: HomePage },
      page('systems', 'systems'),
      page('systems/:systemId', 'system-detail'),
      page('factions', 'factions'),
      page('factions/:factionId', 'faction-detail'),
      page('stations', 'stations'),
      page('stations/:stationId', 'station-detail'),
      page('ebgs', 'ebgs-api-overview'),
      page('tick', 'tick'),
      page('profile', 'profile-data'),
      page('admin', 'admin-data'),
      page('admin/users', 'admin-users'),
      page('about', 'about'),
      page('about/termsandconditions', 'tandc'),
      page('about/disclaimer', 'disclaimer'),
      page('about/privacypolicy', 'privacy-policy'),
      page('guide', 'guide'),
      ...(browserConfig.donateEnabled ? [page('donate', 'donate')] : []),
      { path: ':pathMatch(.*)*', name: 'not-found', component: () => import('@/pages/NotFoundPage.vue') }
    ]
  }
]

export const createAppRouter = () =>
  createRouter({
    history: createWebHistory(),
    routes,
    scrollBehavior: (to, from, saved) => saved ?? { top: 0 }
  })
