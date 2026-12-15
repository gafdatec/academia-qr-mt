# B39 · Aislamiento por academia: contexto, extensión Prisma, RLS y roles — repo `academia-qr-mt`

**Alcance (ADR-0001 §4, capas 1 y 2):** cada consulta de la API corre para UNA academia. Dos capas independientes; cualquiera de las dos sola ya aísla (probado: el arnés pasa con la extensión apagada y falla con las dos apagadas).

## Capa 2 · Base de datos (la que manda)
- Migración `20261217000000_b39_tenant_rls`: política `alq_tenant` **solo para `alq_app`** en las 35 tablas de academia: `USING / WITH CHECK (academy_id = (SELECT alq_current_academy()))` (el sub-select se evalúa una vez por sentencia). `academies`: solo `SELECT` de la propia. `plan_catalog_state`: global (`alq_global`, catálogo firmado). Otros roles sin BYPASSRLS siguen sin ver nada (defensa B2).
- `alq_current_academy()` = `app.academy_id` de la conexión o la única academia (dedicada); con 2+ y sin ajuste → 42501 (falla cerrado, también en lecturas).
- `alq_academy_id(slug)` (SECURITY DEFINER): id por slug sin depender de RLS (academia de la instalación; B40: subdominio).
- La migración crea `alq_app` sin LOGIN si no existe (las políticas lo nombran). `prisma/deploy/roles.sql`: `alq_app` **NOBYPASSRLS**, sin `INSERT/UPDATE/DELETE` en `academies`; `alq_ops` BYPASSRLS sin superusuario ni DDL, LOGIN solo con `OPS_DB_PASSWORD` (deploy-db.mjs), si no, NOLOGIN. El `REVOKE` de `_prisma_migrations` va protegido (bases armadas sin Prisma, pruebas).

## Capa 1 · Código (`@alq/database`)
- `tenant-context.ts`: `AsyncLocalStorage`. `runInAcademy(id, fn)`, `runGlobal(motivo, fn)`, `runInRequestScope(id, fn)`, `bindAcademy(id)` (una sola vez por petición), `requireAcademyId()`. Un resultado *thenable* se espera DENTRO del alcance (las promesas de Prisma son perezosas). `setTestFallbackAcademy` solo con `NODE_ENV=test`.
- `tenant-pool.ts` (`AcademyPool extends pg.Pool`): antes de cada `query()`/`connect()` fija `app.academy_id` (nivel sesión) si la conexión tenía otra academia; sin academia la deja en `''`. Una conexión reutilizada por otra academia siempre se cambia antes de su siguiente sentencia; si `set_config` falla, la conexión se destruye. Requiere conexión directa (la config rechaza `pgbouncer=true`).
- `tenant-extension.ts`: agrega `academyId` a todo `where` (lecturas, updates, deletes, upsert, agregados) y a `data` escalar (create/createMany/upsert.create); `data` con relaciones usa el DEFAULT de la columna (misma academia, WITH CHECK). Rechaza un `academyId` de otra academia y cambiarlo. Sin academia → `AcademyContextError` antes de enviar SQL. `$queryRaw` no se reescribe: lo cubre RLS.
- `createTenantPrismaClient(url)` = pool + extensión (lo usa SOLO `PrismaService`). `createPrismaClient` queda para scripts del dueño (semilla, demo). `currentAcademyId(db)` de B38 se eliminó.

## API
- `AcademyContextMiddleware` (todas las rutas): abre el alcance con la academia de la instalación (`DeploymentAcademy`, `DEPLOYMENT_ACADEMY_SLUG`, por defecto `academia`). Si la base está caída, sigue sin academia (salud responde; lo demás → 503).
- `AuthGuard`: el JWT lleva `aid` (academia de la sesión, leída del INSERT de la sesión); `bindAcademy(aid)` antes de cargar la sesión, que se lee bajo RLS: un `aid` que no coincide con su sesión = 401. Tokens sin `aid` (anteriores a B39) = 401 → la web refresca una vez.
- Fuera de petición: `DeploymentAcademy.run()` en el arranque (licencia, avisos legales, entrega de licencia) y en el despachador de correos (no hereda la academia de la petición que lo despertó).
- `AcademyContextError` → 503 `SERVICE_UNAVAILABLE` sin detalles. `tenant-sources.spec.ts` prohíbe en `src/` fijar `app.academy_id`, crear otro cliente, usar `runGlobal`/`bindAcademy`/`runInRequestScope` fuera de su sitio y `setTestFallbackAcademy`.

## Pruebas
- `packages/database`: `tenant-rls.int.spec.ts` (roles; RLS como `alq_app` con `SET ROLE` en todas las tablas; WITH CHECK; guardia con padre invisible; sin ajuste con 2 academias = 42501; cliente de la API: modelo, `findFirst` por clave natural, SQL crudo, transacciones interactivas y por lotes, 24 consultas concurrentes de dos academias sobre el mismo pool, rechazos sin contexto); guardia de esquema con la política activa (antes `it.todo`); `security.int.spec.ts` ahora exige políticas solo para `alq_app`; unitarias del contexto y la extensión.
- `apps/api`: las e2e corren como `alq_app` (global-setup con `roles.sql` y contraseña de prueba; límite de conexiones levantado solo en pruebas). `b39-tenant-isolation.e2e-spec.ts`: academia B creada por el dueño; **todas** las rutas con id del documento OpenAPI (≈77) en ambos sentidos → 404, sin datos ajenos y huella (md5 por tabla) de la otra academia intacta; listas/reportes con y sin filtros de B; escrituras con ids de B en el cuerpo y QR de B; los 5 caminos B38-08 (scan, asistencia manual, pagos, offline-sync con el mismo `clientRef`; importación con el mismo `sha256`) + usuario y código de local repetidos.

## Límites conocidos (siguientes tareas)
- B40: el inicio de sesión, el refresco y las rutas públicas usan la academia de la instalación; el subdominio decide en B40 (y exige `aid` = academia del host).
- B41: caché Redis de suscripción y límites sin prefijo por academia; cron y correo recorren solo la academia de la instalación; archivos (`storage/local/{token}`) y QR v1 con la misma clave para todas.
- Desarrollo local con `academia` (superusuario) se salta RLS; las e2e y producción usan `alq_app`.
