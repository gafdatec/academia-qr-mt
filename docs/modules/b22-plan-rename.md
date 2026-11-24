# B22 — Plan "Multisede" renamed to "Ilimitado"

**Status: implemented, pending verify-b22 + security audit B22-A.** Decision 46 (user, 23-nov-2026). No schema, dependency, license or price changes.

**What changes**
- `packages/shared/src/subscription.ts`: `PLAN_CATALOG` entry `MULTISITE` → `name: 'Ilimitado'`. Everything that shows a plan name reads it from the catalog: "Mi plan" (cards, upgrade buttons, WhatsApp and email texts), the terms' plan table (`{{plan.multisite.name}}`).
- `apps/api/src/modules/subscription/subscription-notices.ts`: the 90 % notice says "Puedes mejorar a Estándar o Ilimitado".
- Tests: `packages/shared/src/plan-names.spec.ts` (new), `my-plan-screen.spec.tsx` and the title of one `b17-subscription.e2e-spec.ts` case.

**What does not change**
- The code `MULTISITE` (Prisma enum `SubscriptionPlan`, signed licenses, `scripts/license/issue-license.mjs --plan MULTISITE`, `planKey` in `legal/render.ts`). Renaming it would invalidate every license already issued and need a migration.
- Prices, limits, the terms template (its frozen SHA-256 in `versions.spec.ts` stays the same).

**Gotcha: legal re-acceptance**
The terms template is unchanged, but the filled text now says "Ilimitado", so its content hash changes. An installation whose admin already accepted the terms sees the mandatory "documentos pendientes" dialog again and must accept; the deadline is computed as before (B17/B18), so on an old installation it may already be past and the staff stay blocked until the admin accepts. No academia-qr installation is in production yet (decision: local only until the subscription is tested), so only local demos are affected: accept again after updating.
