# Academia QR — Sistema de asistencia con QR (marca blanca)

Producto sin marca para academias deportivas: alumnos, apoderados, horarios, asistencia con QR
desde el celular (funciona sin internet), pagos y mensualidades, búsqueda y notificaciones.
**Una instalación por academia.** Nombre, iniciales, color y logo se cambian en un solo archivo:
`packages/shared/src/brand.ts` (guía: [`docs/BRANDING.md`](docs/BRANDING.md)).

Monorepo (pnpm 12 + Turborepo): `apps/web` (Next.js 16), `apps/api` (NestJS 12), `packages/*`.
Arquitectura: `docs/ARQUITECTURA.md` · Reglas para agentes: `AGENTS.md`.

## Requisitos

- Node.js 24 LTS (`nvm use`), pnpm 12.18.0 (`npm i -g --allow-scripts=pnpm pnpm@12.18.0`), Docker Desktop con integración WSL.

## Inicio rápido

```bash
pnpm install
cp .env.example .env
cp packages/database/.env.example packages/database/.env
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
pnpm db:up            # Postgres :5433 y Redis :6380 (solo 127.0.0.1)
pnpm db:generate
pnpm build
pnpm --filter @alq/database db:ping
pnpm dev              # web http://localhost:3000 · api http://localhost:4000/api/v1/health
```

## Verificación completa

```bash
bash scripts/verify-b1.sh 2>&1 | tee verify-b1.log
```
