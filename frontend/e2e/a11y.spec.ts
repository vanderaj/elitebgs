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
import boomAcquisitions from './fixtures/boom-acquisitions.json' with { type: 'json' }
import boomReinforcements from './fixtures/boom-reinforcements.json' with { type: 'json' }
import factionHistory from './fixtures/faction-history.json' with { type: 'json' }
import faction from './fixtures/faction.json' with { type: 'json' }
import factions from './fixtures/factions-list.json' with { type: 'json' }
import ingameids from './fixtures/ingameids.json' with { type: 'json' }
import installations from './fixtures/installations-list.json' with { type: 'json' }
import marketCommodities from './fixtures/market-commodities.json' with { type: 'json' }
import marketStats from './fixtures/market-stats.json' with { type: 'json' }
import blackMarkets from './fixtures/black-markets.json' with { type: 'json' }
import markets from './fixtures/markets-list.json' with { type: 'json' }
import health from './fixtures/health.json' with { type: 'json' }
import outfitting from './fixtures/outfitting-list.json' with { type: 'json' }
import outfittingModules from './fixtures/outfitting-modules.json' with { type: 'json' }
import outfittingStats from './fixtures/outfitting-stats.json' with { type: 'json' }
import ownerChanges from './fixtures/owner-changes.json' with { type: 'json' }
import station from './fixtures/station.json' with { type: 'json' }
import stationMarket from './fixtures/station-market.json' with { type: 'json' }
import stationOutfitting from './fixtures/station-outfitting.json' with { type: 'json' }
import stationShipyard from './fixtures/station-shipyard.json' with { type: 'json' }
import systemHistory from './fixtures/system-history.json' with { type: 'json' }
import stations from './fixtures/stations-list.json' with { type: 'json' }
import system from './fixtures/system.json' with { type: 'json' }
import systems from './fixtures/systems-list.json' with { type: 'json' }
import shipyardShips from './fixtures/shipyard-ships.json' with { type: 'json' }
import shipyardStats from './fixtures/shipyard-stats.json' with { type: 'json' }
import shipyards from './fixtures/shipyards-list.json' with { type: 'json' }

// WCAG 2.2 AA in both themes (see the accessibility skill). Add each page's route here when it
// is ported, and open its dialogs and menus in a test of their own.
const ROUTES = [
  '/',
  '/systems',
  `/systems/${system.docs[0]._id}`,
  '/factions',
  `/factions/${faction.docs[0]._id}`,
  '/stations',
  '/stations?faction=Mother%20Gaia',
  `/stations/${station.docs[0]._id}`,
  '/profile',
  '/squadron',
  '/admin',
  '/about',
  '/about/termsandconditions',
  '/about/disclaimer',
  '/about/privacypolicy',
  '/guide',
  '/ebgs',
  '/tick',
  '/markets',
  '/markets?commodity=grain&side=supply&nearSystem=Arque&maxDistance=200&sort=distance&security=low&security=medium',
  '/markets?side=blackmarket&commodity=battleweapons&nearSystem=Sol&maxDistance=200',
  '/outfitting',
  '/outfitting?module=int_hyperdrive_size5_class5&nearSystem=Sol&maxDistance=50',
  '/outfitting?kind=ships&ship=python&groupBy=government&security=low',
  '/powerplay/boom-acquisitions?power=Aisling%20Duval',
  '/powerplay/boom-reinforcements?power=Aisling%20Duval',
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
  power: 'Aisling Duval',
  supported_factions: [{ ...monitored(faction.docs[0]), primary: true }],
  enemy_factions: [monitored(factions.docs[1])],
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
  await page.route('**/frontend/health', (route) => route.fulfill({ json: health }))
  await page.route('**/frontend/installation-owner-changes**', (route) => route.fulfill({ json: ownerChanges }))
  await page.route('**/api/ingameids/all', (route) => route.fulfill({ json: ingameids }))
  await page.route('**/api/ebgs/v6/installations?**', (route) => route.fulfill({ json: installations }))
  await page.route('**/api/ebgs/v6/markets/commodities', (route) => route.fulfill({ json: marketCommodities }))
  await page.route('**/api/ebgs/v6/markets/stats?**', (route) => route.fulfill({ json: marketStats }))
  await page.route('**/api/ebgs/v6/markets?**', (route) => route.fulfill({ json: markets }))
  await page.route('**/api/ebgs/v6/markets/black-markets?**', (route) => route.fulfill({ json: blackMarkets }))
  await page.route('**/api/ebgs/v6/markets/station?**', (route) => route.fulfill({ json: stationMarket }))
  await page.route('**/api/ebgs/v6/outfitting/station?**', (route) => route.fulfill({ json: stationOutfitting }))
  await page.route('**/api/ebgs/v6/shipyards/station?**', (route) => route.fulfill({ json: stationShipyard }))
  await page.route('**/api/ebgs/v6/outfitting/modules', (route) => route.fulfill({ json: outfittingModules }))
  await page.route('**/api/ebgs/v6/outfitting/stats?**', (route) => route.fulfill({ json: outfittingStats }))
  await page.route('**/api/ebgs/v6/outfitting?**', (route) => route.fulfill({ json: outfitting }))
  await page.route('**/api/ebgs/v6/shipyards/ships', (route) => route.fulfill({ json: shipyardShips }))
  await page.route('**/api/ebgs/v6/shipyards/stats?**', (route) => route.fulfill({ json: shipyardStats }))
  await page.route('**/api/ebgs/v6/shipyards?**', (route) => route.fulfill({ json: shipyards }))
  await page.route('**/api/ebgs/v6/powerplay/boom-acquisitions?**', (route) =>
    route.fulfill({ json: boomAcquisitions }),
  )
  await page.route('**/api/ebgs/v6/powerplay/boom-reinforcements?**', (route) =>
    route.fulfill({ json: boomReinforcements }),
  )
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

    test('a button that links, inside page text, keeps its button colours', async ({ page }) => {
      await mockApi(page)
      await page.goto('/about')
      // Axe can't always work out a button's background, so check the colours directly: page text
      // styles links, and once made the About page's Guide button link-blue on orange
      const guide = page.getByRole('main').getByRole('link', { name: 'Guide', exact: true })
      const [color, decoration] = await guide.evaluate((el) => {
        const style = getComputedStyle(el)
        return [style.color, style.textDecorationLine]
      })
      expect(color).toBe(theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)')
      expect(decoration).toBe('none')
    })

    test('a station page with its outfitting open has no accessibility violations', async ({ page }) => {
      await mockApi(page)
      await page.goto(`/stations/${station.docs[0]._id}`)
      await page.getByRole('button', { name: /^Hardpoints/ }).click()
      await expect(page.getByRole('table', { name: /^Market of/ })).toBeVisible()
      await expectNoViolations(page)
    })

    test('the market filters, open with some chosen, have no accessibility violations', async ({ page }) => {
      await mockApi(page)
      await page.goto('/markets?commodity=grain&economy=%24economy_agri%3B&minStrength=2&state=boom&origin=colonised')
      await page.getByRole('button', { name: /^Filters/ }).click()
      await expect(page.getByLabel('Economy strength at least')).toBeVisible()
      await expectNoViolations(page)
    })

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

    test('a pledged user gets the Boom buttons, and the pledge menu has no accessibility violations', async ({
      page,
    }) => {
      await mockApi(page, true)
      await page.goto('/')
      await page.getByRole('link', { name: 'Boom Reinforcements' }).click()
      await expect(page.getByRole('heading', { level: 1, name: 'Boom Reinforcements' })).toBeVisible()
      await expect(page.getByRole('table', { name: 'Boom Reinforcements: Aisling Duval' })).toBeVisible()
      await page.goto('/profile')
      // As a keyboard user opens it
      await page.getByRole('combobox', { name: 'Pledge to Power' }).focus()
      await page.keyboard.press('ArrowDown')
      await expect(page.getByRole('option', { name: 'No pledge' })).toBeVisible()
      await expectNoViolations(page)
    })

    test('a name’s copy button shows on keyboard focus and copies the name', async ({ page, context }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write'])
      await mockApi(page)
      await page.goto(`/systems/${system.docs[0]._id}`)
      const name = system.docs[0].name
      const button = page.getByRole('button', { name: `Copy ${name}`, exact: true })
      await expect(button).toHaveCSS('opacity', '0')
      await button.focus()
      await expect(button).toHaveCSS('opacity', '1')
      await page.keyboard.press('Enter')
      await expect(page.getByRole('status').filter({ hasText: `Copied “${name}”` })).toBeVisible()
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(name)
      await expectNoViolations(page)
    })

    test('conflicts say when they were last updated (#181)', async ({ page }) => {
      await mockApi(page)
      await page.goto(`/systems/${system.docs[0]._id}`)
      await expect(page.getByText(/^Last updated:/).first()).toBeVisible()
      await page.goto(`/factions/${faction.docs[0]._id}`)
      const conflicts = page.getByRole('table', { name: /: conflicts$/ })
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
      // The panel's own button, which starts with the name (its copy button starts with "Copy")
      const escaped = faction.docs[0].name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      await page.getByRole('button', { name: new RegExp(`^${escaped}`) }).click()
      await expect(page.getByRole('button', { name: 'Stop monitoring' })).toBeVisible()
      await expect(page.getByRole('table')).toBeVisible()
      await expectNoViolations(page)
    })

    test('hiding a monitored faction’s systems, and its dialog, have no accessibility violations', async ({ page }) => {
      await mockApi(page, true)
      const [first] = faction.docs[0].faction_presence
      const withHidden = { ...user, factions: [{ ...user.factions[0], hidden_systems: [first.system_id] }] }
      await page.route('**/auth/user', (route) => route.fulfill({ json: withHidden }))
      await page.goto(`/factions/${faction.docs[0]._id}`)
      await expect(page.getByText('1 of 5 systems hidden.')).toBeVisible()
      const systems = page.getByRole('table', { name: /: systems$/ })
      await expect(systems).not.toContainText(first.system_name)
      await page.getByRole('button', { name: 'Show them' }).click()
      await expect(systems).toContainText(first.system_name)
      await page.getByRole('button', { name: 'Choose systems' }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await expectNoViolations(page)
    })

    for (const path of ['/profile', '/admin', '/squadron']) {
      test(`${path} logged in has no accessibility violations`, async ({ page }) => {
        await mockApi(page, true)
        await page.goto(path)
        await expect(
          path === '/squadron'
            ? page.getByRole('heading', { name: 'Plans for the factions you support' })
            : page.getByText('Cmdr Test').first(),
        ).toBeVisible()
        await expectNoViolations(page)
      })
    }

    for (const [path, doc] of [
      ['/factions', faction.docs[0]],
      ['/systems', system.docs[0]],
    ] as const) {
      test(`${path} logged in links to what the user monitors`, async ({ page }) => {
        await mockApi(page, true)
        await page.goto(path)
        const nav = page.getByRole('navigation', { name: `Your ${path.slice(1)}` })
        await expect(nav.getByRole('link', { name: doc.name })).toHaveAttribute('href', `${path}/${doc._id}`)
        await expectNoViolations(page)
      })
    }

    test('the home page summary of the last tick has no accessibility violations', async ({ page }, testInfo) => {
      await mockApi(page, true)
      await page.goto('/')
      const digest = page.locator('section', { has: page.getByRole('heading', { name: 'Since the last tick' }) })
      await expect(digest.getByRole('status')).toContainText('Since the tick at')
      await expect(digest.getByRole('heading', { name: /^Influence moves/ })).toBeVisible()
      await expect(digest.getByRole('heading', { name: /^Warnings/ })).toBeVisible()
      await digest.screenshot({ path: testInfo.outputPath('digest.png') })
      await expectNoViolations(page)
    })

    test('the squadron plans have no accessibility violations', async ({ page }) => {
      await mockApi(page, true)
      await page.goto('/squadron')
      // The panel's own button: the lists above have Remove buttons that name the faction too
      await page.locator('.v-expansion-panel-title', { hasText: faction.docs[0].name }).click()
      await expect(page.getByRole('status').filter({ hasText: /systems?;/ })).toBeVisible()
      await page.getByRole('button', { name: 'Factions close to it here' }).first().click()
      await expect(page.getByRole('table', { name: /^Factions in / })).toBeVisible()
      await expectNoViolations(page)
    })

    test('the admin page’s Health tab has no accessibility violations', async ({ page }) => {
      await mockApi(page, true)
      await page.goto('/admin')
      await page.getByRole('tab', { name: 'Health' }).click()
      await expect(page).toHaveURL(/tab=health/)
      await expect(page.getByRole('status').filter({ hasText: 'Needs attention' })).toBeVisible()
      await expect(page.getByRole('table', { name: 'EDDN queue' })).toBeVisible()
      await expectNoViolations(page)
    })

    test('the admin page’s Owner changes tab has no accessibility violations', async ({ page }) => {
      await mockApi(page, true)
      await page.goto('/admin?tab=owners')
      await expect(page.getByRole('table', { name: 'Installation owner changes' })).toBeVisible()
      await expect(page.getByRole('button', { name: /^Revert / })).toBeVisible()
      await expectNoViolations(page)
    })

    test('the installation owner dialog has no accessibility violations', async ({ page }) => {
      await mockApi(page, true)
      await page.goto(`/systems/${system.docs[0]._id}`)
      await page.getByRole('button', { name: 'Got it' }).click()
      await page
        .getByRole('button', { name: /^Set the owner of / })
        .first()
        .click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await expectNoViolations(page)
    })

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
        await expect(history.getByRole('button', { name: 'Download every change (CSV)' })).toBeVisible()
        await expectNoViolations(page)
        // The influence tables: a row per tick for a system; a row per system, opening to its ticks, for a faction
        await history.getByText('Influence as a table').click()
        await expect(history.getByRole('table').first()).toBeVisible()
        if (kind === 'factions') {
          const open = history.getByRole('button', { name: /^Ticks in / }).first()
          await open.click()
          await expect(open).toHaveAttribute('aria-expanded', 'true')
        }
        await expectNoViolations(page)
        await history.getByRole('tab', { name: 'Pending states', exact: true }).click()
        await expect(history.getByRole('img', { name: /Pending states of each/ })).toBeVisible()
        await history.getByText('Pending states as a table').click()
        await expect(history.getByRole('table')).toBeVisible()
        await expectNoViolations(page)
      })
    }

    test('influence warnings have no accessibility violations', async ({ page }) => {
      await mockApi(page)
      // The fixture faction is over 75% in several systems, but already expanding in each: take the
      // state away from one, so it gets an Expansion warning
      const warned = structuredClone(faction)
      warned.docs[0].faction_presence[1].active_states = []
      await page.route('**/api/ebgs/v6/factions**', (route) => {
        const query = new URL(route.request().url()).searchParams
        if (query.has('id') && !query.has('timeMin')) void route.fulfill({ json: warned })
        else void route.fallback()
      })
      await page.goto(`/factions/${faction.docs[0]._id}`)
      await expect(page.locator('.influence-warnings').first()).toContainText('Expansion')
      await expectNoViolations(page)
    })

    test('field help in a detail list and a column header has no accessibility violations', async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name === 'narrow', 'Narrow tables have no header row; the column help is tested there')
      await mockApi(page)
      await page.goto(`/factions/${faction.docs[0]._id}`)
      await page.getByRole('button', { name: 'About Government' }).click()
      await expect(page.getByRole('dialog', { name: 'Government' })).toBeVisible()
      await expectNoViolations(page)
      await page.keyboard.press('Escape')
      await page
        .getByRole('columnheader', { name: /Influence/ })
        .getByRole('button', { name: 'About Influence' })
        .click()
      await expect(page.getByRole('dialog', { name: 'Influence' })).toBeVisible()
      await expectNoViolations(page)
    })

    test('the narrow-screen column help has no accessibility violations', async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 })
      await mockApi(page)
      await page.goto(`/factions/${faction.docs[0]._id}`)
      await page.getByRole('button', { name: 'About these columns' }).first().click()
      await expect(page.getByRole('dialog', { name: 'About these columns' })).toBeVisible()
      await expectNoViolations(page)
    })

    test('the state key filtering a table has no accessibility violations', async ({ page }) => {
      await mockApi(page)
      await page.goto(`/factions/${faction.docs[0]._id}`)
      const economic = page.getByRole('button', { name: 'Economic', exact: true })
      await economic.click()
      await expect(economic).toHaveAttribute('aria-pressed', 'true')
      await expectNoViolations(page)
    })

    test('the home page search with results has no accessibility violations', async ({ page }) => {
      await mockApi(page)
      await page.goto('/')
      await page.getByRole('searchbox', { name: 'Name' }).fill('Sol')
      await expect(page.getByRole('status').filter({ hasText: /^Matches:/ })).toBeVisible()
      await expectNoViolations(page)
    })

    test('the narrow-screen menu has no accessibility violations', async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 })
      await mockApi(page)
      await page.goto('/')
      await page.getByRole('button', { name: 'More' }).click()
      await expect(page.getByRole('menuitem', { name: 'About' })).toBeVisible()
      await expect(page.getByRole('menuitem', { name: 'Systems' })).toBeVisible()
      await expectNoViolations(page)
    })
  })
}

test('logging out posts to the server and loads the home page afresh', async ({ page }) => {
  await mockApi(page, true)
  const methods: string[] = []
  await page.route('**/auth/logout', (route) => {
    methods.push(route.request().method())
    return route.fulfill({ json: true })
  })
  await page.goto('/guide')
  await page.getByRole('button', { name: 'Account' }).click()
  await page.getByRole('menuitem', { name: 'Log out' }).click()
  await expect(page).toHaveURL(/\/$/)
  expect(methods).toEqual(['POST'])
})

test('the search pages are one click away without logging in', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'narrow', 'On narrow screens they are in the More menu (tested above)')
  await mockApi(page)
  await page.goto('/')
  const nav = page.getByRole('navigation', { name: 'Main' })
  await nav.getByRole('link', { name: 'Factions' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Factions' })).toBeVisible()
})

test('the top bar fits at the narrowest widths that show its links, and its title', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'narrow', 'Narrow screens use the More menu')
  await mockApi(page, true)
  for (const [width, title] of [
    [960, false],
    [1280, true],
  ] as const) {
    await page.setViewportSize({ width, height: 720 })
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
    await expect(page.locator('.home-title')).toHaveCount(title ? 1 : 0)
    const overflow = await page.evaluate(() => {
      const bar = document.querySelector('.v-toolbar__content')!
      return bar.scrollWidth - bar.clientWidth
    })
    expect(overflow, `${String(width)}px`).toBeLessThanOrEqual(0)
  }
})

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
  await expect(page.getByRole('menuitem', { name: 'Squadron' })).toBeFocused()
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

test('keyboard users can open field help, follow it to the Guide and land on the term', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'narrow', 'Narrow tables have no header row')
  await mockApi(page)
  await page.goto(`/factions/${faction.docs[0]._id}`)
  const help = page.getByRole('columnheader', { name: /Influence/ }).getByRole('button', { name: 'About Influence' })
  // A target of at least 24 by 24 px (2.5.8)
  const box = await help.boundingBox()
  expect(box?.width).toBeGreaterThanOrEqual(24)
  expect(box?.height).toBeGreaterThanOrEqual(24)
  const sortBefore = await page.getByRole('columnheader', { name: /Influence/ }).getAttribute('aria-sort')

  await help.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Influence' })
  await expect(dialog).toBeVisible()
  // Opening help doesn't sort the table
  expect(await page.getByRole('columnheader', { name: /Influence/ }).getAttribute('aria-sort')).toBe(sortBefore)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(help).toBeFocused()

  await page.keyboard.press('Enter')
  await dialog.getByRole('link', { name: 'More about influence in the Guide' }).click()
  await expect(page).toHaveURL(/\/guide#influence$/)
  const term = page.getByRole('heading', { name: 'Influence', exact: true })
  await expect(term).toBeFocused()
  await expect(term).toBeInViewport()
  // Not hidden under the app bar (2.4.11)
  const bar = await page.getByRole('banner').boundingBox()
  const heading = await term.boundingBox()
  expect(heading!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height)
})
