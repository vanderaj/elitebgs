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

import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import factionHistory from './fixtures/faction-history.json' with { type: 'json' }
import faction from './fixtures/faction.json' with { type: 'json' }
import factions from './fixtures/factions-list.json' with { type: 'json' }
import ingameids from './fixtures/ingameids.json' with { type: 'json' }
import station from './fixtures/station.json' with { type: 'json' }
import systemHistory from './fixtures/system-history.json' with { type: 'json' }
import stations from './fixtures/stations-list.json' with { type: 'json' }
import system from './fixtures/system.json' with { type: 'json' }
import systems from './fixtures/systems-list.json' with { type: 'json' }

// WCAG 2.2 AA in both themes (see the accessibility skill). Add each page's route here when it
// is ported, and open its dialogs and menus in a test of their own.
const ROUTES = [
  '/',
  '/systems',
  `/systems/${system.docs[0]._id}`,
  '/factions',
  `/factions/${faction.docs[0]._id}`,
  '/stations',
  `/stations/${station.docs[0]._id}`,
  '/profile',
  '/admin',
  '/about',
  '/about/termsandconditions',
  '/about/disclaimer',
  '/about/privacypolicy',
  '/guide',
  '/ebgs',
  '/tick',
  '/no/such/page',
]

const tick = [{ _id: 't1', time: '2026-12-19T14:05:31.000Z', updated_at: '2026-12-19T14:20:00.000Z' }]
function monitored(doc: { _id: string; name: string }) {
  return {
    id: doc._id,
    name: doc.name,
    name_lower: doc.name.toLowerCase(),
  }
}
const user = {
  _id: 'u1',
  id: '1',
  username: 'Cmdr Test',
  discriminator: '0',
  access: 'ADMIN',
  factions: [monitored(faction.docs[0])],
  systems: [monitored(system.docs[0])],
}
const users = {
  docs: [
    user,
    { _id: 'u2', id: '2', username: 'Another Cmdr', discriminator: '0', access: 'NORMAL', factions: [], systems: [] },
  ],
  total: 2,
  limit: 10,
  page: 1,
  pages: 1,
}

async function mockApi(page: Page, loggedIn = false) {
  await page.route('**/api/ebgs/v6/ticks**', (route) => route.fulfill({ json: tick }))
  await page.route('**/auth/user', (route) => route.fulfill({ json: loggedIn ? user : {} }))
  await page.route('**/auth/check', (route) => route.fulfill({ json: loggedIn }))
  await page.route('**/frontend/users**', (route) => route.fulfill({ json: users }))
  await page.route('**/api/ingameids/all', (route) => route.fulfill({ json: ingameids }))
  // Real responses from a seeded database, trimmed (e2e/fixtures): a request with a time window
  // gets a record with history, one with an id the detail record, any other a page of the list
  const entities = {
    systems: [system, systems, systemHistory],
    factions: [faction, factions, factionHistory],
    stations: [station, stations, station],
  }
  for (const [path, [one, list, history]] of Object.entries(entities)) {
    await page.route(`**/api/ebgs/v6/${path}?**`, (route) => {
      const query = new URL(route.request().url()).searchParams
      void route.fulfill({ json: query.has('timeMin') ? history : query.has('id') ? one : list })
    })
  }
}

async function expectNoViolations(page: Page) {
  // Measure the page at rest: a menu fading in has text below its final contrast
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'))
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  const found = results.violations.map(
    (v) => `${v.id}: ${v.help} [${v.nodes.map((n) => n.target.join(' ')).join(', ')}]`,
  )
  expect(found).toEqual([])
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(`${theme} theme`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((name) => localStorage.setItem('theme', name), theme)
    })

    for (const path of ROUTES) {
      test(`${path} has no accessibility violations`, async ({ page }) => {
        await mockApi(page)
        await page.goto(path)
        await expect(page.locator('h1')).toBeVisible()
        await expectNoViolations(page)
      })
    }

    test('the login dialog has no accessibility violations', async ({ page }) => {
      await mockApi(page)
      await page.goto('/')
      await page.getByRole('banner').getByRole('button', { name: 'Log in' }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await expectNoViolations(page)
    })

    test('the account menu has no accessibility violations', async ({ page }) => {
      await mockApi(page, true)
      await page.goto('/')
      await page.getByRole('button', { name: 'Account' }).click()
      await expect(page.getByRole('menuitem', { name: 'Log out' })).toBeVisible()
      await expectNoViolations(page)
    })

    test('conflicts say when they were last updated (#181)', async ({ page }) => {
      await mockApi(page)
      await page.goto(`/systems/${system.docs[0]._id}`)
      await expect(page.getByText(/^Last updated:/).first()).toBeVisible()
      await page.goto(`/factions/${faction.docs[0]._id}`)
      const conflicts = page.getByRole('table').last()
      // A column header on wide screens; on narrow ones the table becomes a list labelled per row
      await expect(conflicts.getByText('Last updated', { exact: true }).first()).toBeVisible()
    })

    test("a faction's systems show the change at the last tick (#145)", async ({ page }) => {
      await mockApi(page)
      await page.goto(`/factions/${faction.docs[0]._id}`)
      const systems = page.getByRole('table').first()
      await expect(systems.getByText('Change at last tick', { exact: true }).first()).toBeVisible()
    })

    test('a detail page with the monitor button has no accessibility violations', async ({ page }) => {
      await mockApi(page, true)
      await page.goto(`/factions/${faction.docs[0]._id}`)
      await expect(page.getByRole('button', { name: /monitor/i })).toBeVisible()
      await expectNoViolations(page)
    })

    test('the home page with a monitored faction open has no accessibility violations', async ({ page }) => {
      await mockApi(page, true)
      await page.goto('/')
      await page.getByRole('button', { name: new RegExp(faction.docs[0].name) }).click()
      await expect(page.getByRole('button', { name: 'Stop monitoring' })).toBeVisible()
      await expect(page.getByRole('table')).toBeVisible()
      await expectNoViolations(page)
    })

    for (const path of ['/profile', '/admin']) {
      test(`${path} logged in has no accessibility violations`, async ({ page }) => {
        await mockApi(page, true)
        await page.goto(path)
        await expect(page.getByText('Cmdr Test').first()).toBeVisible()
        await expectNoViolations(page)
      })
    }

    test('the delete account dialogs have no accessibility violations', async ({ page }) => {
      await mockApi(page, true)
      await page.goto('/profile')
      // On a small screen the cookie notice covers the button, as it would for a new visitor
      await page.getByRole('button', { name: 'Got it' }).click()
      await page.getByRole('button', { name: 'Delete account' }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await expectNoViolations(page)
      await page.goto('/admin')
      await page.getByRole('button', { name: 'Delete Another Cmdr' }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await expectNoViolations(page)
    })

    for (const [kind, doc] of [
      ['systems', system.docs[0]],
      ['factions', faction.docs[0]],
    ] as const) {
      test(`the ${kind} history charts and their tables have no accessibility violations`, async ({ page }) => {
        await mockApi(page)
        await page.goto(`/${kind}/${doc._id}`)
        const history = page.locator('section', { has: page.getByRole('heading', { name: 'History' }) })
        await expect(history.getByRole('img', { name: /Influence of each/ })).toBeVisible()
        await expectNoViolations(page)
        await history.getByRole('tab', { name: 'Pending states', exact: true }).click()
        await expect(history.getByRole('img', { name: /Pending states of each/ })).toBeVisible()
        await history.getByText('Pending states as a table').click()
        await expect(history.getByRole('table')).toBeVisible()
        await expectNoViolations(page)
      })
    }

    test('the narrow-screen menu has no accessibility violations', async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 })
      await mockApi(page)
      await page.goto('/')
      await page.getByRole('button', { name: 'More' }).click()
      await expect(page.getByRole('menuitem', { name: 'About' })).toBeVisible()
      await expectNoViolations(page)
    })
  })
}

test('the page reflows without horizontal scrolling', async ({ page }) => {
  await mockApi(page)
  for (const path of ROUTES) {
    await page.goto(path)
    await expect(page.locator('h1')).toBeVisible()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow, path).toBeLessThanOrEqual(0)
  }
})

test('keyboard users can open a menu and move through it with the arrow keys', async ({ page }) => {
  await mockApi(page, true)
  await page.goto('/')
  await page.getByRole('button', { name: 'Account' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menuitem', { name: 'Profile' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menuitem', { name: 'Log out' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Account' })).toBeFocused()
})

test('keyboard users can skip to the content and see where focus is', async ({ page }) => {
  await mockApi(page)
  await page.goto('/')
  await page.keyboard.press('Tab')
  const skip = page.getByRole('link', { name: 'Skip to main content' })
  await expect(skip).toBeFocused()
  await expect(skip).toBeInViewport()
  await page.keyboard.press('Enter')
  await expect(page.locator('#main')).toBeFocused()
  await page.keyboard.press('Tab')
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)
  expect(outline).not.toBe('none')
})
