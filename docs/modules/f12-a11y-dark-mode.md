# F12 — Accessibility (WCAG 2.2 AA) and dark mode (`apps/web`)

**Status: CLOSED (2026-11-11).** verify-f12 RESULT: PASS (47/47). Audit F12-B: RESULT: PASS (1 medium reclassified as info + 1 info accepted, no fix; triage in the project, tareas/F12-B-triage.md): the 7-day chart tooltip and the dialog overlay stay navy in both themes on purpose.

**Scope (ARQUITECTURA §15, decision 21):** contrast, visible focus, keyboard, screen-reader names and touch targets on every screen, plus a dark theme. No API change, no new dependency. Playwright e2e and PWA polish moved to **F13**.

**Layout:** `app/globals.css` (semantic color tokens: light values in `@theme`, dark values in `:root[data-theme="dark"]`; utilities `on-navy` and `theme-light`; `prefers-reduced-motion`) · `lib/theme/theme.ts` (`ThemePreference`, `readThemePreference`, `setThemePreference`, `watchTheme`, `THEME_SCRIPT`) · `lib/theme/use-theme.ts` (`useThemePreference`, `ThemeSync` mounted in `providers.tsx`) · `lib/theme/contrast.ts` (+ `contrast.spec.ts`) · `components/ui/menu.ts` (`menuItemClass`) · theme radio group in `components/shell/user-menu.tsx`.

**Rules**
1. Screens use semantic tokens only: `bg-surface` (cards, dialogs, menus, top bar), `bg-mist` (page), `border-line`/`divide-line` (decorative), `border-field` (inputs, selects, checkboxes: >= 3:1), `text-ink`/`text-muted`/`text-heading`/`text-accent`, `bg-accent-soft` (hover/selected), `bg-primary text-on-primary` (primary buttons, selected chips), `bg-danger-solid` (destructive), `danger|success|warning(-soft)`, `focus`, `info`. Never `bg-white` or `text-navy-*` on a screen.
2. The fixed `navy-*` scale is only for areas that are navy in both themes (sidebar, mobile drawer, auth panel, offline banners, overlays, camera). Those areas carry `on-navy` (white focus ring: the blue one is 2.8:1 on navy).
3. Theme: `system` (default, follows `prefers-color-scheme` live), `light` or `dark`, picked in the account menu ("Tema de la pantalla"). Stored only in this browser (`localStorage` `alq-theme`; absent = system; blocked storage = system). `THEME_SCRIPT` (constant inline script in `<head>`, `suppressHydrationWarning` on `<html>`) sets `data-theme` before the first paint, switches to light on `beforeprint` and restores it on `afterprint`. Other tabs follow through the `storage` event.
4. Always light (`theme-light`, re-declares the light tokens for its subtree): the student QR (ficha and portal: scanners need dark modules on white) and the receipt (`.print-receipt`).
5. Contrast is a test, not a review: `contrast.spec.ts` parses `globals.css` and checks every text pair (>= 4.5:1) and component pair (>= 3:1) in both themes, that the dark block redefines every semantic token and that `theme-light` equals the light values. A new token or color must be added there.
6. Focus: global `:focus-visible` ring with `--color-focus`; menu items show an outline when highlighted (keyboard), not only the soft background. Skip link "Saltar al contenido" in both shells (already from F2/F9).
7. Touch targets: 44 px on touch screens (`pointer-coarse:min-h-11` / `min-w-11`) for `Button size="sm"`, link buttons, filter chips, the sync chip, the site map buttons and tel/mailto links; desktop keeps the compact 36 px (>= 24 px, WCAG 2.5.8). Name links inside list rows stay 24 px tall (AA met).
8. Accessible names contain the visible text (WCAG 2.5.3): the account menu trigger has no `aria-label` (visible name + role + "menú de la cuenta"; phone: hidden text "Menú de la cuenta de …"); the portal logo link reads its wordmark + ": inicio del portal".
9. The receipt page has its `h1` (`Receipt titleAs="h1"`); in dialogs the receipt title stays a `p` (the dialog has its title).

**Verification done in F12:** axe-core 4 in Chrome against a production build with a fixture API: 31 routes (admin, portal, auth, offline) × light/dark × phone/desktop = 0 violations (wcag2a/aa, 21aa, 22aa, best-practice); 28 dialogs opened from the admin screens: 0 violations, focus moves inside; Tab walk with a visible focus on every element. Automated tools miss part of WCAG: a manual pass with TalkBack/VoiceOver on the scanner and the portal QR is recommended before B13.

**Gotchas**
1. Tailwind 4 theme variables are plain CSS variables: overriding them under `[data-theme="dark"]` or inside `on-navy` / `theme-light` re-colors every utility (opacity modifiers included) without `dark:` classes. `dark:` exists (`@custom-variant`) but should rarely be needed.
2. The reduced-motion rule is unlayered on purpose (beats every Tailwind layer without `!important`); spinners keep turning slowly.
3. `<html>` hydration warnings are suppressed only for the attribute set by the theme script; do not add other server/client differences there.
