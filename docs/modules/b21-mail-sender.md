# B21 — Email sender per academy (`packages/email`, `apps/api`, docs)

**Status: implemented; verify-b21 33/33; audit B21-A PASS (0 critical/high) + fix 1.** Decision 45 (user, 23-nov-2026). No schema, dependency or screen changes.

**Model (decision 45)**
- One Mailtrap account of GafdaTec and **one verified sending subdomain for every installation** (e.g. `notificaciones.<domain>`). DNS (verification, DKIM, SPF, DMARC `p=none`, no MX) is done once; a new academy never touches mail DNS.
- Each installation (one per academy) sets:
  - `MAIL_FROM` = `Academy name <INSTANCE_ID@notificaciones.<domain>>`. The display name wins over `MAIL_FROM_NAME` (B11.1); Mailtrap accepts any local part on a verified domain, so there are no mailboxes to create.
  - `MAIL_REPLY_TO` = the academy's real address (any provider, Gmail included). Sent as `reply_to` (already supported since B11).
  - The same `MAILTRAP_API_TOKEN`.
- Not used: the academy's own domain as sender (its DNS would have to be verified in Mailtrap and it would still share the account's reputation).

**Footer (`packages/email`)**
- Before B21 every email said "Por favor, no respondas a este mensaje", which contradicts a Reply-To that reaches the academy.
- `ReplyContext` (React context in `layout.tsx`, default `false`) + `footerNote(canReply)`. `renderEmail(template, payload, { appUrl, canReply })` wraps every template in the provider, so no template changed.
- `MailDispatcher.deliver` passes `canReply: Boolean(config.MAIL_REPLY_TO)`. With it: "Si tienes alguna consulta, responde a este mensaje: le llegará a la academia." Without it: the old line.

**Docs**
- `docs/deploy/railway.md`: §3 `MAIL_FROM` (shared subdomain) and new `MAIL_REPLY_TO` rows; §5 Mailtrap paragraph (once per subdomain, new academy checklist, shared reputation, plan); §6 step 5 checks the sender name, footer and reply; §8 runbook fixed to **four** crons (there is no `cron-email`, §2).
- `docs/BRANDING.md` step 3, `docs/ARQUITECTURA.md` v2.37 (stack row, roadmap B21, decision 45; decision 29 points to 45).
- `apps/api/.env.example`: `MAIL_REPLY_TO` line (added by `apply-b21.sh` if missing, because the source bundle has no `.env*` files).

**Tests**
- `packages/email/src/reply-footer.spec.ts`: default keeps "no respondas"; `canReply` invites to reply in html and text and never says "no respondas"; also in a template with its own links (password reset).
- `apps/api/src/infra/config/env.mail.spec.ts`: `MAIL_FROM` on the shared subdomain (name wins), `MAIL_REPLY_TO` optional and any mailbox, malformed one stops the boot, Mailtrap body carries `from.name` and `reply_to`.

**Gotchas**
1. Reply-To only changes where replies go; the visible sender is still the shared subdomain. Families who write a new email (not a reply) need the academy address from elsewhere (portal, landing).
2. One reputation for all academies: watch bounces and complaints per installation in Mailtrap (the sender address tells which one).
3. `MAIL_REPLY_TO` stays optional (Alianza Lima and dev keep working without it); production installations of the SaaS should always set it.

**Audit B21-A (PASS, 0 critical / 0 high) and fix 1**
- MEDIO-01 (CRLF in `MAIL_REPLY_TO`): false positive. `z.email()` already rejects it; now covered by `env.mail.spec.ts`.
- MEDIO-02 (CRLF / control characters in the sender name): fixed. `CONTROL_CHARS` in `env.schema.ts` rejects C0 controls and DEL in the `MAIL_FROM` display name and in `MAIL_FROM_NAME`; the API refuses to boot.
- MEDIO-03 (shared reputation without mitigations): `railway.md` §5 now lists who receives mail, a weekly per-sender review, the per-installation cut (`MAIL_PROVIDER=log`) and the send-only token.
- BAJO-01 (`Boolean(MAIL_REPLY_TO)`): accepted; the value is already a validated email or undefined.
- BAJO-02 (log provider output not tested): accepted; outside B21 (B11 code, unchanged).
- BAJO-03 (rotation checklist order, §8): accepted; B21 only changed five crons to four.
