# B3 — API core (`apps/api`)

**Status: IN REVIEW.** Pending: `verify-b3.sh` → security audit → close commit.

**Layout:** `src/infra/{config,logger,prisma,redis,http}` · `src/common/errors` · `src/modules/health`. `main.ts` and the e2e tests share `configureApp()` (`infra/http/configure-app.ts`), so tests run the production HTTP pipeline.

**Config:** `loadConfig()` (Zod 4, `infra/config/env.schema.ts`) validates at startup and fails fast listing **key names only** (never values). Inject with `@Inject(APP_CONFIG) config: AppConfig`. Keys: `NODE_ENV PORT APP_URL LOG_LEVEL DATABASE_URL DATABASE_POOL_MAX REDIS_URL REDIS_KEY_PREFIX TRUST_PROXY SWAGGER_ENABLED`. Production rules: `APP_URL` https, `REDIS_URL` rediss://, Swagger forbidden. Each later task adds only its own keys. Local `.env` is loaded by `main.ts` (`process.loadEnvFile`, real env wins; never in production).

**Endpoints:** `GET /api/v1/health` (liveness, no I/O) · `GET /api/v1/health/ready` → 200 `ok` | 200 `degraded` (Redis down: it is only a cache) | 503 `DATABASE_UNAVAILABLE` problem with `checks`. Swagger (dev only): `/api/docs`, `/api/docs/openapi.json`.

**Errors (RFC 9457):** throw `AppException(status, code, { detail, errors, extensions })`; codes live in `@alq/shared` (`ERROR_CODES`, `ProblemDetailsSchema`, `problemType()` → `urn:alq:problem:<kebab>`). Global `ProblemDetailsFilter` answers `application/problem+json` with `code`, `instance` (path without query) and `requestId`. Nest HttpExceptions map by status; Prisma P2002/P2003/P2025/P2034 → 409/409/404/409; connection errors → 503; anything else → 500 `INTERNAL_ERROR` with no message (logged with stack).

**Validation:** global Nest 12 `StandardSchemaValidationPipe`; use `@Body({ schema })` / `@Query({ schema })` with Zod schemas from `@alq/shared` → 400 `VALIDATION_FAILED` with `errors[{path,message}]`. Invalid JSON → 400 `MALFORMED_JSON`; body > 1 MB → 413.

**Logging:** nestjs-pino. JSON in prod, pretty in dev. `x-request-id` reused if safe, else UUID; echoed in the response. Request logs keep method + path only (no query, no headers). Redacted: auth/cookie headers, passwords, tokens, DNI, email, phone, names, birth date, address. Health liveness is not logged.

**Infra services:** `PrismaService.client` (single client, pg pool `DATABASE_POOL_MAX`, lazy connect, `ping()`); `RedisService.client` (ioredis 6, lazy, key prefix `alq:`, 1 s command timeout, `ping()`). Redis callers must catch errors and fall back to Postgres.

**HTTP hardening:** helmet (CSP `default-src 'none'` unless Swagger), no `x-powered-by`, CORS disabled (same origin), `trust proxy` = `TRUST_PROXY`, JSON-only body parser.

**Gotchas**
1. Create the app with `{ bodyParser: false, bufferLogs: true }` and call `configureApp()` — otherwise the 1 MB limit, error mapping of body-parser errors and logger are missing.
2. Nest turns invalid JSON into a 400 that quotes the body (V8 message) → `bodyParserErrorHandler` converts it first; the mapper also never echoes messages containing "JSON".
3. pnpm 12 `minimumReleaseAge`: packages published < 24 h ago are rejected (`@nestjs/swagger` pinned to 12.1.0, not 12.1.1). `@scarf/scarf` (swagger-ui telemetry) build is denied in `allowBuilds`.
4. e2e (`pnpm --filter @alq/api test:e2e`) needs Postgres + Redis (`pnpm db:up` locally; services in CI).
5. Body-parser failures (malformed JSON, > 1 MB) happen before the pino-http middleware: the problem has no `requestId` and the request is not access-logged. Accepted for B3; revisit if B4 rate limiting needs it.
