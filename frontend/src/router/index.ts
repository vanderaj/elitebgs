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

import {
  createRouter,
  createWebHistory,
  type ParamValue,
  type ParamValueZeroOrMore,
  type RouteRecordInfo,
  type RouteRecordRaw,
} from 'vue-router'
import MainLayout from '@/layouts/MainLayout.vue'
import HomePage from '@/pages/HomePage.vue'
import type { LegalDocument } from '@/pages/LegalPage.vue'

/**
 * Keeps each page's name and path as literal types, for the typed route map below. The records
 * are checked against RouteRecordRaw where they become `routes` (checking them here would make
 * the map depend on itself, through a redirect's typed name).
 */
function definePages<const R extends readonly { path: string; name: string }[]>(records: R): R {
  return records
}

function legal<const Path extends string, const Name extends string>(path: Path, name: Name, doc: LegalDocument) {
  return { path, name, component: () => import('@/pages/LegalPage.vue'), props: { doc } }
}

// Every page, under the layout at /. Paths are relative to it.
const pages = definePages([
  { path: '', name: 'home', component: HomePage },
  { path: 'systems', name: 'systems', component: () => import('@/pages/SystemListPage.vue') },
  {
    path: 'systems/:systemId',
    name: 'system-detail',
    component: () => import('@/pages/SystemDetailPage.vue'),
    props: true,
  },
  { path: 'factions', name: 'factions', component: () => import('@/pages/FactionListPage.vue') },
  {
    path: 'factions/:factionId',
    name: 'faction-detail',
    component: () => import('@/pages/FactionDetailPage.vue'),
    props: true,
  },
  { path: 'stations', name: 'stations', component: () => import('@/pages/StationListPage.vue') },
  {
    path: 'stations/:stationId',
    name: 'station-detail',
    component: () => import('@/pages/StationDetailPage.vue'),
    props: true,
  },
  { path: 'ebgs', name: 'ebgs-api-overview', component: () => import('@/pages/ApiOverviewPage.vue') },
  {
    path: 'powerplay/boom-acquisitions',
    name: 'boom-acquisitions',
    component: () => import('@/pages/BoomListPage.vue'),
    props: { kind: 'acquisitions' },
  },
  {
    path: 'powerplay/boom-reinforcements',
    name: 'boom-reinforcements',
    component: () => import('@/pages/BoomListPage.vue'),
    props: { kind: 'reinforcements' },
  },
  { path: 'markets', name: 'markets', component: () => import('@/pages/MarketsPage.vue') },
  { path: 'outfitting', name: 'outfitting', component: () => import('@/pages/OutfittingPage.vue') },
  { path: 'tick', name: 'tick', component: () => import('@/pages/TickPage.vue') },
  { path: 'profile', name: 'profile-data', component: () => import('@/pages/ProfilePage.vue') },
  { path: 'squadron', name: 'squadron', component: () => import('@/pages/SquadronPage.vue') },
  { path: 'admin', name: 'admin-data', component: () => import('@/pages/AdminPage.vue') },
  // The old site's user list had its own address; it is the whole admin page now
  { path: 'admin/users', name: 'admin-users', redirect: { name: 'admin-data' } },
  { path: 'about', name: 'about', component: () => import('@/pages/AboutPage.vue') },
  legal('about/termsandconditions', 'tandc', 'terms'),
  legal('about/disclaimer', 'disclaimer', 'disclaimer'),
  legal('about/privacypolicy', 'privacy-policy', 'privacy'),
  { path: 'guide', name: 'guide', component: () => import('@/pages/GuidePage.vue') },
  { path: ':pathMatch(.*)*', name: 'not-found', component: () => import('@/pages/NotFoundPage.vue') },
])

export const routes: RouteRecordRaw[] = [{ path: '/', component: MainLayout, children: [...pages] }]

// Typed routes: each page's name, path and params, worked out from `pages`, so a link or
// navigation to a name that doesn't exist, or without its params, fails to compile.
type Segments<Path extends string> = Path extends `${infer Head}/${infer Rest}` ? Head | Segments<Rest> : Path
type ParamBody<Segment> = Segment extends `:${infer Body}` ? Body : never
type ParamName<Body extends string> = Body extends `${infer Name}(${string}`
  ? Name
  : Body extends `${infer Name}*`
    ? Name
    : Body
// A repeatable param (`*`) is a list: optional when building a link, always there once matched
type ParamValueOf<Body extends string, Raw extends boolean> = Body extends `${string}*`
  ? Raw extends true
    ? ParamValueZeroOrMore<true>
    : string[]
  : ParamValue<Raw>
type Params<Path extends string, Raw extends boolean> = {
  [Body in ParamBody<Segments<Path>> as ParamName<Body>]: ParamValueOf<Body, Raw>
}
type Page = (typeof pages)[number]

export type AppRouteMap = {
  [P in Page as P['name']]: RouteRecordInfo<
    P['name'],
    `/${P['path']}`,
    Params<P['path'], true>,
    Params<P['path'], false>
  >
}

declare module 'vue-router' {
  interface TypesConfig {
    RouteNamedMap: AppRouteMap
  }
}

export function createAppRouter() {
  return createRouter({
    history: createWebHistory(import.meta.env.BASE_URL),
    routes,
    // A link to a part of a page (the Guide's terms) scrolls to it, clear of the app bar (the
    // router ignores scroll-margin-top, so the offset matches the one in main.css)
    scrollBehavior: (to, _from, saved) => saved ?? (to.hash ? { el: to.hash, top: 80 } : { top: 0 }),
  })
}
