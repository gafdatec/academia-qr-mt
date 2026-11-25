# F25 — In-app onboarding: guides, welcome and "Primeros pasos" (`apps/web`, `apps/e2e`)

**Status: implemented, pending verify-f25 + security audit F25-A.** Decision 48 (user, 24-nov-2026). API: B23.

**Libraries (exact pins):** `driver.js` 1.14.0 (MIT: overlay, highlight, positioning, keyboard) · `gsap` 3.15.1 (standard no-charge license) + `@gsap/react` 2.1.2 (`useGSAP`, registered once in `lib/onboarding/gsap.ts`). GSAP code follows the official `gsap-react` / `gsap-core` skills: `useGSAP` with `scope` and automatic cleanup, `contextSafe` for handlers, `autoAlpha` and transforms only, `gsap.matchMedia()` with `prefers-reduced-motion` (final state at once).

**Pieces**
- `lib/onboarding/`: guide catalog (`guides-admin.ts`, `guides-operation.ts`, `guides-portal.ts`, one entry per guide of `@alq/shared` ONBOARDING_TOURS: title, summary, routes, steps; texts may depend on the role), `checklist.ts` (texts/screens of "Primeros pasos"), `tour-steps.ts` (first visible `[data-tour]` per step, missing targets skipped, waits until the screen settles), `tour-runner.ts` (Driver.js settings in Spanish + card decorated and animated with GSAP: eyebrow "Guía · X", "n de N", progress bar, "Saltar guía"), `onboarding-api.ts` (TanStack Query, key `['onboarding', userId]`).
- `components/onboarding/`: `OnboardingProvider` (in both shells; runs one guide at a time, a guide of another screen navigates there first), `OnboardingLayer` (welcome on the first sign-in + one hint per screen whose guide is PENDING, 1.2 s after the page loads), `WelcomeDialog`, `GuideHint`, `HelpMenu` ("?" in the top bar: this screen's guide, all guides, Primeros pasos, restart, stop suggestions), `GuidesDialog`, `GettingStarted` (card on `/admin` and `/portal`).
- Styles: `globals.css` `.alq-tour` (semantic tokens, light/dark, 44 px targets on touch), overlay `--color-brand-950` at 70 %, `driver.js/dist/driver.css` imported in the root layout.

**Where it shows:** admin: only inside `SubscriptionGate` (never with a suspended plan), paused while the plan status loads and while the mandatory legal dialog is open; never with the phone's offline session. Portal: everywhere but the offline session.

**Anchors:** steps target `data-tour="…"` attributes, never CSS classes. List screens share `page-header`, `page-action`, `page-action-2`, `page-filters`, `page-list`; the rest are named per screen (`scanner-camera`, `portal-billing`…). `guides.spec.ts` fails if a target has no anchor in the source or a route has no page.

**e2e:** the global setup calls `POST /onboarding/dismiss-all` for every demo user (the other specs never see guides); `onboarding.spec.ts` resets them for the site admin and the guardian and dismisses them again at the end.

**Gotchas**
1. A new screen element used by a guide needs its `data-tour`; a renamed button needs the guide text updated (texts quote the labels).
2. Changing a screen enough to re-show its guide = raise `version` in `@alq/shared` ONBOARDING_TOURS (B23), never rename the key.
3. During a guide the page cannot be clicked (`disableActiveInteraction`), a click outside does not close it (Esc, X, "Saltar guía" do). Changing screen stops it silently.
