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

// WCAG 2.2 AA in both themes (see the accessibility skill). Add each page's route here when it
// is ported, and open its dialogs and menus in a test of their own.
const ROUTES = [
  '/',
  '/systems',
  '/about',
  '/about/termsandconditions',
  '/about/disclaimer',
  '/about/privacypolicy',
  '/guide',
  '/ebgs',
  '/tick',
  '/no/such/page'
]

const tick = [{ _id: 't1', time: '2026-12-19T14:05:31.000Z', updated_at: '2026-12-19T14:20:00.000Z' }]
const user = { _id: 'u1', id: '1', username: 'Cmdr Test', access: 'ADMIN' }

const mockApi = async (page: Page, loggedIn = false) => {
  await page.route('**/api/ebgs/v6/ticks**', (route) => route.fulfill({ json: tick }))
  await page.route('**/auth/user', (route) => route.fulfill({ json: loggedIn ? user : {} }))
  await page.route('**/auth/check', (route) => route.fulfill({ json: loggedIn }))
}

const expectNoViolations = async (page: Page) => {
  // Measure the page at rest: a menu fading in has text below its final contrast
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'))
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  const found = results.violations.map(
    (v) => `${v.id}: ${v.help} [${v.nodes.map((n) => n.target.join(' ')).join(', ')}]`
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
      await page.getByRole('button', { name: 'Log in' }).click()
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
