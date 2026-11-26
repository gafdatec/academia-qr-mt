# B25 — Acadexy (product of Gafda E.I.R.L.), Resend and legal documents version 1.1

**Status: implemented, pending verify-b25 + security audit B25-A and the lawyer's review.** Decisions 54 and 55 (user, 25-nov-2026). No schema or dependency changes.

## 1. Acadexy, a product of Gafda E.I.R.L. (decision 55)
- `packages/shared/src/product.ts`: `PRODUCT` = Acadexy, `acadexy.app`, `contacto@acadexy.app`, WhatsApp, and the company (Gafda E.I.R.L., RUC, address). One source for the site, the web, the API defaults and the legal documents. It is not the academy brand (`brand.ts`).
- Site: `SITE` reads `PRODUCT`; footer "Acadexy es un producto de Gafda E.I.R.L." + RUC; JSON-LD `Organization` = Gafda E.I.R.L. Contact links go to `contacto@acadexy.app`.
- API: `SALES_CONTACT_WHATSAPP` / `SALES_CONTACT_EMAIL` default to `PRODUCT` (`contacto@acadexy.app`; it also receives the copy of each legal acceptance).
- Web ("Mi plan", license errors): the provider the academy deals with is **Acadexy** (licenses, plans, support); receipts are issued by **Gafda E.I.R.L. (Acadexy)**.
- `contacto@acadexy.app` has no mailbox: Cloudflare Email Routing forwards it to Gafda's Gmail (`docs/deploy/railway.md` §5).

## 2. Resend instead of Mailtrap (decision 55)
- `apps/api/src/infra/mail/resend-provider.ts` replaces `mailtrap-provider.ts`: `POST https://api.resend.com/emails`, `Authorization: Bearer re_…`, plain `fetch`, 15 s timeout.
  - `Idempotency-Key: outbox-<outbox id>` (Resend keeps it 24 h): a retry after a timeout returns the first answer, no second email (Mailtrap had no such key).
  - `from` = `"Academy name" <INSTANCE_ID@notificaciones.acadexy.app>` (name quoted and escaped); `to` = the bare address; `reply_to` = `MAIL_REPLY_TO`; tags `template` and `outbox_id` (only `[A-Za-z0-9_-]`).
  - Permanent (`FAILED`, no retry): 400, 422 and 409 `invalid_idempotent_request`. Retried: 401/403 (key, unverified domain), 409 concurrent, 429 (quota/rate), 5xx, timeouts and network errors. `last_error` never holds an address (`safeReason`).
- Config: `MAIL_PROVIDER` = `log` | `resend` (production requires `resend`), `RESEND_API_KEY` (`re_…`, required with `resend`); `MAILTRAP_API_TOKEN`, `MAILTRAP_SANDBOX_INBOX_ID` and `mailtrap-sandbox` are gone. To try real delivery locally: `MAIL_PROVIDER=resend` with a test key and `delivered@resend.dev`.
- Web: `providerLabel('resend')` = "Resend"; the debt-reminder test-mode notice only disappears with `resend`.
- `apply-b25.sh` updates the tracked `.env.example` files (`MAILTRAP_*` → `RESEND_API_KEY`, `MAIL_PROVIDER=mailtrap…` → `log`) and warns if a local `.env` still has Mailtrap values (the API would not start).
- Deploy (`railway.md` §3, §5): one Resend account of Gafda (plan Pro, US$20/month, 50 000 emails, no daily cap), domain `notificaciones.acadexy.app` verified once in Cloudflare DNS, a *Sending access* key limited to that domain in every installation. Alianza Lima stays on Mailtrap (another repo and account).

## 3. Legal documents version 1.1 (decision 54)
- Version 1.0 of every document is untouched (same SHA-256). 1.1 is a new entry in `LEGAL_VERSIONS`, effective **2027-01-01** (`V1_1_EFFECTIVE_FROM`): until then 1.0 stays in force and 1.1 shows as "próxima versión". From that date the academies have 14 days to accept terms and DPA 1.1 and `/cron/reminders` emails each guardian once about the new privacy policy (B18).
- `packages/shared/src/legal/v1-1.ts`: each 1.1 body = the frozen 1.0 body + exact replacements (a replacement whose text is not found exactly once throws at import).
- Terms: intro (**Acadexy**, the platform Gafda provides), 1.3 (subdomain of `acadexy.app`), 2.3 (trial of 7 days with at most 80 students, the Básico limit), 4.3 (no deletion "salvo lo dispuesto en la cláusula 4.5"), new **4.5 "Prueba no contratada"** (deletion of the installation, database and photos 15 calendar days after the suspension, backups at the end of their 30-day cycle, copy of the data on request until then, 9.3's 60 days do not apply), 7.1 (the Acadexy brand belongs to Gafda), 9.3 (only for hired plans).
- DPA: 1 (the Acadexy platform), 4.1 (**Resend — Plus Five Five, Inc., United States** instead of Mailtrap), 6 (a trial that was not hired: 15 days, copy until then).
- Privacy policy: 1 ("usamos Acadexy, la plataforma de Gafda E.I.R.L."), 7 (data of an academy that does not hire the system are deleted 15 days after it loses access).
- Contact `contacto@acadexy.app` in every version (1.0 takes it from `LEGAL_PARAMS` too; no academy has accepted 1.0 yet).
- New variables: `provider.productName`, `provider.website`, `terms.resendLocation`, `plan.trialStudents`, `plan.trialDeleteDays` (1.0 still uses `terms.mailtrapLocation`).

## Tests
- shared: `versions.spec.ts` pins the three 1.1 hashes; `legal.spec.ts` +4 (trial texts, DPA/privacy texts and kept 1.0 lines, Acadexy/contact/Resend, 1.0 in force until the date); `subscription.spec.ts` contact.
- API: `mail.spec.ts` (Resend provider), `env.mail.spec.ts`, `env.schema.spec.ts` (resend required, production, key format, contact default), `env.storage.spec.ts`, `logger.options.spec.ts`, `legal-publications.spec.ts` (own catalog); e2e `b17-license` (copy to `contacto@acadexy.app`), support `create-test-app.ts`, `subscription.ts`.
- web: `debt-reminders.spec.ts`, `my-plan-screen.spec.tsx`. site: `site.spec.ts` +1.

## Lawyer
- PDF: `documentos-legales-v1.1-revision.pdf` (summary, questions, 1.0 vs 1.1 table, full 1.1 texts with the changes highlighted; academy data as «fields»). Not in the repo.
- If the lawyer asks for changes before 2027-01-01: edit `v1-1.ts` and the 1.1 hashes in a new task (no installation will have accepted it). After that date, any change is a 1.2.
