# F23 — Legal screens (`apps/web`)

**Status: CLOSED (2026-11-22).** verify-f23 RESULT: PASS (59/59, 52 Playwright). Audit F23-A: RESULT: PASS. Web only (no API, shared, schema or dependency changes). Base: B18 (`3c0cfb3`). API and rules: `docs/modules/b18-legal-versions.md`. Decision 41.

**Public pages** (`app/legal/{terminos,privacidad}`, `components/legal/`, no session, prerendered)
- `PublicLegalScreen`: `GET /legal/:doc` (in force) or `GET /legal/:doc/versions/:version` from `?version=` (read with `readSearchParam` + `popstate`, never `useSearchParams`; anything but "major.minor" is ignored, `parseVersionParam`). Title as `<h1>` (the text's own `# Title` line is dropped), status badge, "Qué cambió en esta versión", the text through `LegalDocumentText page` (escaped by `legalMarkdownToHtml`), "Imprimir".
- `LegalVersionList` (`GET /legal/:doc/versions`): every version, Vigente / Anterior / Próxima; the one in force keeps the plain address (the one family emails link). Notices for a previous version ("Ver la versión vigente") and for an upcoming one already published.
- 404: privacy before the academy data → "todavía no publicó su política de privacidad"; unknown version → message + back to the one in force. Other errors → retry.
- `LegalLinks` (terms + privacy, never the DPA): `(auth)/layout.tsx` (login and the other account screens), footer of `PortalShell` and of the legal pages.

**Mandatory dialog** (`components/subscription/legal-update-dialog.tsx`, rendered by `SubscriptionGate`)
- SYSTEM_ADMIN (`legal.write`) while `status.legalPending`: reads `GET /legal/preview`; opens only when something is pending. Per document `LegalChangeNote` (`lastAcceptedVersion`): first acceptance / "Cambió de la versión 1.0 a la 1.1" + "Qué cambió" / "Cambiaron los datos de tu academia". Also shown in `AcceptLegalDialog` and the activation dialog (same fields).
- Not dismissible (Escape, outside, X). "Revisar después" hides it until the next visit, kept in React state only (nothing stored); a different set of pending texts opens it again. Description = deadline (`legalDeadline`) or "Venció el plazo". It also opens over the suspended screen. `ACADEMY_PROFILE_REQUIRED` → "Ir a Mi plan". `LEGAL_DOCUMENT_CHANGED` → re-reads and clears the boxes.

**Tests:** `lib/legal/legal.spec.ts`, `components/legal/public-legal-screen.spec.tsx`, `components/subscription/legal-update-dialog.spec.tsx`, `(auth)/auth-layout.spec.tsx`, portal footer in `portal.spec.tsx`. Playwright `legal.spec.ts` (desktop: login → terms, unknown version, privacy not published; guardian portal footer). Suite: 52 tests.

**Gotchas**
1. The e2e database has no academy profile: the privacy page there always shows the "not published" message; the dialog is covered by unit tests only (it needs an activated license).
2. Pending (from B17/B18): purge of withdrawn students after 2 years, lawyer review of the texts.
