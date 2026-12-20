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
import MainLayout from '@/layouts/MainLayout.vue'
import HomePage from '@/pages/HomePage.vue'
import type { LegalDocument } from '@/pages/LegalPage.vue'

// Pages still to be ported from the Vue 2 site (legacy/) show a placeholder. Route names and
// paths are the old ones, so links keep working as pages arrive.
const notPorted = () => import('@/pages/NotPortedPage.vue')

const page = (path: string, name: string): RouteRecordRaw => ({ path, name, component: notPorted })

const legal = (path: string, name: string, doc: LegalDocument): RouteRecordRaw => ({
  path,
  name,
  component: () => import('@/pages/LegalPage.vue'),
  props: { doc }
})

export const routes: RouteRecordRaw[] = [
  {
    path: '/',
    component: MainLayout,
    children: [
      { path: '', name: 'home', component: HomePage },
      { path: 'systems', name: 'systems', component: () => import('@/pages/SystemListPage.vue') },
      {
        path: 'systems/:systemId',
        name: 'system-detail',
        component: () => import('@/pages/SystemDetailPage.vue'),
        props: true
      },
      { path: 'factions', name: 'factions', component: () => import('@/pages/FactionListPage.vue') },
      {
        path: 'factions/:factionId',
        name: 'faction-detail',
        component: () => import('@/pages/FactionDetailPage.vue'),
        props: true
      },
      { path: 'stations', name: 'stations', component: () => import('@/pages/StationListPage.vue') },
      {
        path: 'stations/:stationId',
        name: 'station-detail',
        component: () => import('@/pages/StationDetailPage.vue'),
        props: true
      },
      { path: 'ebgs', name: 'ebgs-api-overview', component: () => import('@/pages/ApiOverviewPage.vue') },
      { path: 'tick', name: 'tick', component: () => import('@/pages/TickPage.vue') },
      page('profile', 'profile-data'),
      page('admin', 'admin-data'),
      page('admin/users', 'admin-users'),
      { path: 'about', name: 'about', component: () => import('@/pages/AboutPage.vue') },
      legal('about/termsandconditions', 'tandc', 'terms'),
      legal('about/disclaimer', 'disclaimer', 'disclaimer'),
      legal('about/privacypolicy', 'privacy-policy', 'privacy'),
      { path: 'guide', name: 'guide', component: () => import('@/pages/GuidePage.vue') },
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
