---
name: accessibility
description: Make the Elite BGS website accessible (WCAG 2.2 AA in both the light and dark themes) and its HTML and CSS correct. Covers alt text, labels and accessible names, headings and landmarks, keyboard and focus, colour contrast and the theme palette, charts and tables, motion, reflow, and the automated and manual checks. Use for any frontend change, when adding or porting a page or component, changing colours or the theme, adding images, icons, charts, tables or forms, or when asked about accessibility, a11y, WCAG, screen readers, alt text, contrast or HTML validity.
---

# Accessibility and HTML/CSS correctness

**Standard: WCAG 2.2 level AA, in both the light and the dark theme, at every width from 320px.** Each change has to pass the checks listed under "Checks" below. When a requirement can't be met, say so in the PR, don't skip it silently.

Usability improvements are a separate, later phase. This skill covers conformance and correctness.

## Text alternatives (1.1.1)

| Image | What to write |
|---|---|
| Informative image | `alt` saying what it shows, not "image of". |
| Decorative image | `alt=""`. This includes the logo inside a link or button that already has a label. |
| Image that is the only content of a link or button | `alt` (or the control's `aria-label`) saying where it goes or what it does: "Elite BGS home", not "logo". |
| Image next to text that says the same | `alt=""`, so it isn't read twice. |
| Inline SVG | `aria-hidden="true" focusable="false"` when decorative; otherwise `role="img"` plus `aria-label` or `<title>`. |
| `v-icon` | Vuetify marks icons `aria-hidden`. An icon-only `v-btn` needs `aria-label`, and a `title` for sighted mouse users. |
| `v-img`, `v-avatar :image` | `v-avatar :image` renders an `<img>` with no `alt`: use `<v-avatar><v-img :src="…" alt="" /></v-avatar>`. `v-img` passes `alt` to its `<img>`. |
| Charts (ECharts) | Use `aria.enabled` for the generated description, plus a text alternative with the same data: a visible or expandable data table, or a summary sentence for each series. Influence history must be readable without the chart. |

Faction, system and station names are data. When they appear in `alt` or labels, use them in the right place ("Influence of Canonn in Varati"), never placeholder text.

## Structure and semantics (1.3.1, 2.4.6, 4.1.2)

- One `<h1>` per page, then headings in order with no skipped levels. Choose typography classes for looks (`text-headline-large`), and heading elements for structure.
- Landmarks:
  - `v-app-bar` renders `<header>`, and `v-main` renders `<main id="main">`
  - use `<nav aria-label="…">` for groups of navigation links
  - use `<footer>` for the footer
- Lists of things are `<ul>`/`<ol>` or `v-list`. Data tables are `<table>` with `<th scope>` and a caption or `aria-label`. `v-data-table` provides `th`, but give it an `aria-label`.
- Use the real element:
  - `<button>`, or `v-btn` without `to` or `href`, for actions
  - `<a>`, or `v-btn` with `to` or `href`, for navigation
  - never a clickable `div` or `span`
- Never nest interactive elements, such as a button inside a link or a link inside a button.
- Page title: every route sets `useHead({ title })`. The title template adds "| Elite BGS". Detail pages put the entity name in the title.
- `<html lang="en">`. Mark text in another language with `lang` on its element.

## Names and labels (2.4.4, 2.5.3, 3.3.2)

- Every control has an accessible name. Icon-only controls get `aria-label`.
- **Label in name:** when a control shows text, its accessible name must contain that text. For example, a tick button showing "17:54" is named "Last tick at 17:54 UTC".
- Link text says where the link goes: no "click here", and no several "More" links that look alike. Add `aria-label` with the entity name when the visible text repeats.
- Form fields: `v-text-field` and similar components take `label`. Placeholder text doesn't count as a label. Error messages use the component's error props, so they are associated with the field. Use `autocomplete` where it applies.

## Keyboard and focus (2.1.1, 2.1.2, 2.4.1, 2.4.3, 2.4.7, 2.4.11)

- Everything works with the keyboard, in a logical order, with no traps. Vuetify dialogs and menus trap and return focus themselves: don't override that.
- A `v-menu` of links or actions uses the menu pattern: `<v-list role="menu">` and `role="menuitem"` on each `v-list-item`. Vuetify gives the list `role="list"` but link items `role="link"`, which axe reports as a list with no list items. VMenu already provides the arrow keys and Escape that the menu role promises.
- **Skip link:** "Skip to main content" is the first focusable element (in `MainLayout.vue`).
- **Route changes:** `MainLayout.vue` moves focus to `<main>` after each in-app navigation, so screen reader users hear the new page. Keep that behaviour for new layouts.
- **Visible focus:** `src/styles/main.css` draws a `:focus-visible` outline in the body text colour, at least 3:1 against the page and the toolbar in both themes. Don't remove outlines, and don't hide focus behind sticky headers (2.4.11): `scroll-margin-top` handles anchors.
- Hover-only content (tooltips) must not be the only way to get information, and must also show on focus.
- Help text uses a toggletip, not a tooltip (`FieldHelp`): a labelled button (`About <field>`, `aria-haspopup="dialog"`) that opens a `role="dialog"` card on tap, click or Enter, stays open, and closes on Escape or a click elsewhere, with focus back on the button. Works on touch screens, where hover doesn't exist (1.4.13).
- Links to a part of a page (`/guide#influence`) scroll it clear of the app bar (the router's `top: 80` offset) and focus it when the target has `tabindex="-1"` (`MainLayout`).

## Colour and contrast (1.4.1, 1.4.3, 1.4.11)

- **Text** needs 4.5:1, or 3:1 when it is at least 24px, or at least 18.66px bold. **Icons, control outlines, chart lines and focus indicators** need 3:1 against what is next to them.
- **The palette** is in `src/plugins/vuetify.ts`, and every theme colour defines its `on-` colour explicitly. Vuetify uses each colour both as a fill, with `on-*` text on it, and as a text colour on `surface` or `background` (text and outlined variants, links). So both must pass in **both** themes.
  - `src/plugins/vuetify.test.ts` checks this.
  - To add or change a colour, change it in both themes and keep that test passing.
- Don't use hard-coded colours in components. Use theme colours (`color="primary"`, `rgb(var(--v-theme-…))`), so both themes stay correct.
- **Colour is never the only signal:**
  - faction states and conflict sides need text or icons as well
  - chart series need labels or legends, plus different markers or dash styles
  - links in body text are underlined
- **Medium-emphasis text** (`text-medium-emphasis`) passes on `surface`. Don't stack an opacity on top of it. Disabled text is exempt.

## Charts (ECharts, when they arrive)

- Series colours come from a palette checked at 3:1 against the chart background in each theme.
- Use different line dash and marker shapes for each series, so the chart doesn't rely on colour.
- Turn on `aria: { enabled: true }`, and give each chart a text alternative (a table or summary).
- Keyboard users must be able to reach the data; the table counts.
- Respect `prefers-reduced-motion` by turning off chart animation.

## Motion, reflow and resizing (1.4.4, 1.4.10, 1.4.12, 2.2.2, 2.3.3)

- Wrap animation in `@media (prefers-reduced-motion: no-preference)`, or turn it off under `reduce`. This includes the loading spinner in `public/css/index.css`.
- **Reflow:** at 320px CSS width there's no horizontal scrolling except inside data tables and charts.
- **Zoom:** text zoom to 200% must not clip or overlap. Use `rem` and avoid fixed heights on text containers.
- **Text spacing:** overriding line, letter and word spacing must not break the layout.
- **Target size:** pointer targets are at least 24×24px (2.5.8). Vuetify's default buttons and icons meet this, but `density="compact"` lists need checking.

## Dynamic content (4.1.3)

- Loading, empty and error states are announced: use `role="status"`, or `aria-live="polite"`, for "Loading…", "No results" and "Couldn't load …".
- Snackbars are fine, but an important message must not disappear before it can be read: no auto-dismiss under 5 seconds when it needs action.

## HTML and CSS correctness

- **Valid HTML:** `npm run lint:html` (html-validate with the Vue plugin) checks `index.html` and every `.vue` template.
  - IDs are unique.
  - Elements are allowed where they are used (no `<div>` inside `<p>`, no block content inside inline content).
  - Buttons have a `type`: Vuetify sets it on `v-btn`, so this applies to raw `<button>`.
  - Attributes are valid.
- **CSS:**
  - Use theme variables and Vuetify utility classes, not raw colours.
  - No `!important`; Vuetify 4 uses CSS layers, so put overrides in a layer (`src/styles/main.css` uses `@layer overrides`). The one exception is the reduced-motion reset, which must beat every component's animation.
  - Use `rem` for type, and logical properties (`margin-inline`) for spacing that depends on text direction.
  - Don't convey meaning with CSS `content:`.
- No CDN-loaded fonts, icons or scripts. Everything is bundled, so pages work offline and without third-party requests.

## Checks

Automated (CI runs all of them):

```bash
npm run lint        # includes eslint-plugin-vuejs-accessibility (alt text, labels, roles, interactive elements)
npm run lint:html   # html-validate on index.html and .vue templates
npm test            # unit tests, including the palette contrast test and axe on mounted components (expectNoAxeViolations)
npm run test:a11y   # Playwright + axe in Chromium: every route in both themes, at desktop width and at 320px
```

- `expectNoAxeViolations()` (`src/test/axe.ts`) runs axe-core on a mounted component in happy-dom. It skips colour contrast, because happy-dom doesn't do layout. Contrast is covered by the palette test and the Playwright run.
- The Playwright accessibility tests (`e2e/a11y.spec.ts`) build the app, mock the API, and run axe with the WCAG 2.0, 2.1 and 2.2 A/AA rules. When a page is ported, add its route to the list there, and open any dialogs and menus it has, so they are tested too.

Manual, for each new page:
1. Keyboard only, from the address bar: skip link, every control reachable in order, focus always visible, dialogs return focus.
2. Screen reader spot check (Orca on Fedora, or NVDA): headings list, landmarks, control names, the page announced after navigation.
3. 200% zoom and a 320px-wide window: no clipping, no horizontal scroll outside tables and charts.
4. Both themes.

## Done criteria for a page or component

- The automated checks above pass, with the page's route added to `e2e/a11y.spec.ts`.
- The manual checks have been done, and the PR says so.
- Any known gap is listed in the PR, with the WCAG criterion it fails.
