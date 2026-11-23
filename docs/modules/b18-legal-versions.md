# B18 — Versioned legal documents (`packages/shared`, `apps/api`, `packages/database`, `packages/email`)

**Status: CLOSED (2026-11-22).** verify-b18 61/61; commits `d9ae09e`, `8dec7e5`, `43b5a0a`, `3c0cfb3`; CI green. Base: B17 + F22. Decision 40. Screens: F23. Acceptance, profile and the three templates: `docs/modules/b17-subscription.md`.

**Catalog** (`packages/shared/src/legal/versions.ts`)
- `LEGAL_VERSIONS`: every version of `terms`, `dpa`, `privacy`, oldest first. Each `LegalTemplate` now has `changes` (1–10 lines of plain Spanish, v1.0 = "Primera versión."). `LEGAL_TEMPLATES` = newest entry (titles only); what is **in force** is `currentLegalTemplate(catalog, id, limaToday)` = newest version whose `effectiveFrom` has come (a future date publishes it in advance as `UPCOMING`).
- **A new wording = a new entry** at the end (higher "major.minor", later date, same `required`). `checkLegalCatalog` + `versions.spec.ts` enforce the rules and **freeze every published version** (SHA-256 of title, version, date, required, changes, body): editing a published text fails the tests. Pin the new hash after the lawyer approves it.
- `PUBLIC_LEGAL_DOCUMENT_IDS` (`terms`, `privacy`) and `LEGAL_PAGE_PATHS` (`/legal/terminos`, `/legal/privacidad`, pages of F23).

**API** (`modules/subscription`; catalog injected with `LEGAL_CATALOG_TOKEN`, e2e override `createTestApp(..., { legalCatalog })`)
- Public (rate limit `legal-public`): `GET /legal` (index: title, page, version, `available`, `upcoming`), `GET /legal/:doc/versions` (newest first, `CURRENT | PREVIOUS | UPCOMING`), `GET /legal/:doc/versions/:version` (any published version, filled with today's academy data). DPA and unknown/bad versions → 404; privacy → 404 until the academy profile exists.
- `GET /legal/preview` items add `changes` and `lastAcceptedVersion` (newest accepted version of that document, any text) so F23 can say "cambió de la 1.0 a la 1.1" or "cambiaron los datos de la academia". Public bodies always `lastAcceptedVersion: null`.
- `legal_publications` (PK document + version, RLS, CHECKs): first time this installation served each version. **The 14 days count from the later of `effectiveFrom` and that day** (`acceptableSince`): a version deployed after its date never starts with fewer days (before B18 a past date could suspend at once). Not recorded yet = counts from today. Recorded at boot (`LegalNotices.onApplicationBootstrap`, never stops the boot) and by `/cron/reminders`.

**Families** (`LegalNotices.run`, `/cron/reminders` → `privacyNotices`)
- New privacy version in force → one `LEGAL_PRIVACY_UPDATE` email per live guardian with an email and at least one non-deleted student (one per address; withdrawn students' families included: their data are still kept). Idempotency key `legal-privacy:<version>:<guardianId>`; the version is claimed (`families_notified_at`, `families_notified`) in the same transaction, so two runs never send twice.
- The first privacy version an installation sees is marked as told at once (nothing changed for families). Waits while there is no academy profile or the text cannot render. Template switched off (`EMAIL_ENABLED_TEMPLATES`) → closed with 0 (no late blast). Older versions replaced before being told are closed with 0; versions this code does not know (newer deploy) are left alone.
- Template on by default (user 22-nov-2026). Every family email (attendance, receipt, class cancelled, overdue, privacy update) has a footer link to `APP_URL/legal/privacidad` (page in F23).

**Gotchas**
1. Never edit a published template body or its `changes`: add a version (the frozen hashes test fails otherwise). Accepted copies stay valid: their hash is of the rendered text.
2. e2e use run-unique versions (`<random>.0`) because the e2e database is shared; `b18-legal-versions` boots a default app first so its privacy version is not the database's first.
3. `b17-license` "new profile data" only passes on a fresh test database (its new address was already accepted on a rerun); verify/CI reset it first.
4. Still pending: automatic purge of withdrawn students after 2 years (own task), lawyer review of the texts.
