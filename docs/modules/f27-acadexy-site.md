# F27 — Acadexy public site (`apps/site`, no API or database changes)

**Status: implemented, pending verify-f27 + security audit F27-A.** Decision 50 (user, 25-nov-2026).

**What:** GafdaTec's sales site for the SaaS, product name **Acadexy** (`acadexy.app`), for academies of any sport. New app `@alq/site` (Next.js 16, `output: 'export'`, served by **Caddy** like the F14 landing; no Node server, no cookies, no forms). It is NOT an academy landing (that is F14 `apps/landing` in the academy repos) and never shows academy data.

**One page:** hero (photo of an academy entrance + sample arrivals + "yellow card" of an overdue fee), how it works (3 steps), sports gallery (football, volleyball, swimming, basketball, martial arts + more), overdue fees, families (attendance email), features, plans, how to start (trial → plan, same data), demo, FAQ, call to action, footer with Gafda's data. Every CTA opens WhatsApp `51916501927` with a prefilled text (`waLink`).

**Single sources:** plans, limits, prices, annual months, IGV note and trial days come from `@alq/shared` (`PLAN_CATALOG`, `TRIAL_DAYS`, `ANNUAL_MONTHS_CHARGED`, `PRICES_INCLUDE_IGV`, `IGV_PERCENT`); the JSON-LD offers use the same values. Copy, sports and FAQ live in `src/content/site.ts`. Acadexy is not an academy brand: it never goes in `brand.ts`.

**Build env (`NEXT_PUBLIC_*`, already in turbo.json):** `NEXT_PUBLIC_SITE_URL` (https origin, default `https://acadexy.app`), `NEXT_PUBLIC_SITE_INDEXING=on` to allow search engines (otherwise robots `Disallow: /`, `noindex`, empty sitemap), `NEXT_PUBLIC_DEMO_URL` (optional https link to the public demo; empty = "Pedir una demostración" by WhatsApp). Invalid URLs fail the build (`seo.ts`).

**SEO:** title/description, canonical, Open Graph + Twitter (`public/og.png` 1200×630), `lang="es-PE"`, JSON-LD `Organization` + `SoftwareApplication` (one PEN `Offer` per plan, `valueAddedTaxIncluded: false`) + `FAQPage`, `robots.txt`, `sitemap.xml`, one `h1`, self-hosted Archivo (`@fontsource-variable/archivo`), static HTML.

**Motion (GSAP 3.15, official `greensock/gsap-skills`):** plugins registered once in `src/lib/gsap.ts` (`useGSAP`, `DrawSVGPlugin`, `ScrollTrigger`); every animation inside `useGSAP` with `scope` and `gsap.matchMedia()` (`MOTION_OK`, nothing moves with "reduce motion"). One hero timeline with labels (court lines drawn, headline, photo, arrivals, yellow card) and one scrubbed ScrollTrigger (line of "Cómo funciona"). Transforms/autoAlpha only; `[data-reveal]` hidden by an inline script only when JS and motion are on (dropped after 3.5 s).

**Photos:** `public/fotos/<id>-<width>.webp` (2 widths), AI-generated with Blueprint Studio (people are not real; the footer says the photos are illustrative). To replace one, keep the id and the ratio (wide 3:2, tall 4:5).

**Deploy:** separate Railway project of GafdaTec (`docs/deploy/railway.md` §11), service `site` from `apps/site/Dockerfile`. CI `docker` job builds the image and checks it is non-root.

**Tests:** `seo.spec.ts` (origin, indexing, demo URL, JSON-LD offers/FAQ, `<` escaped), `plans.spec.ts` (catalog parity, IGV, soles format), `site.spec.ts` (WhatsApp links, sports, unique FAQ).
