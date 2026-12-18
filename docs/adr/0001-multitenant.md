# ADR-0001 · Acadexy multitenant: tabla compartida + `academy_id` + RLS, con modo dedicado

- **Estado:** aceptada (16-dic-2026, chat 3 del roadmap: ADR + B38)
- **Repositorio:** `gafdatec/academia-qr-mt` (carpeta `~/projects/academia-qr-mt`), nunca `academia-qr`
- **Base:** `claude/multitenant-evaluacion.md` (proyecto) y `academia-qr` en `4f7c558` (B37 + F39 cerrados)

## 1. Contexto

Hoy cada academia es una instalación propia (modelo silo): un proyecto Railway con `web`, `api`,
Postgres, Redis, buckets y cron, una rama `academia/<INSTANCE_ID>` y su subdominio. Cuesta
US$ 6–10 al mes por academia, la prueba gratis tarda en crearse y cada actualización se despliega
N veces. La base asume una sola academia: singletons `id = 1`, únicos globales (usuario, correo,
código de local, documento, recibo), RLS activado sin políticas y `alq_app` con `BYPASSRLS`.

## 2. Decisión

1. **Opción C con modo D:** una aplicación y una base para muchas academias (*pool*), con
   `academy_id` en cada tabla de academia, aislamiento en dos capas (código + RLS) y el mismo
   código desplegado también como **instalación dedicada** (una sola fila en `academies`), que es
   lo que hoy se vende y se sigue vendiendo desde `academia-qr`.
2. **Repositorio aparte** (decisión del usuario, 14-dic-2026), en lugar de la rama `multitenant`
   que proponía la evaluación: `academia-qr-mt` se creó con todo el historial de `academia-qr`,
   así que los dos comparten commits. En este repo:
   - `origin` = `academia-qr-mt` (push), `upstream` = `academia-qr` (**solo fetch**: el push está
     deshabilitado por `setup-mt.sh`).
   - La línea multitenant es `main` de `academia-qr-mt`; el CI corre en cada push (el `ci.yml`
     no cambia). Nada de este repo despliega: Cloudflare Pages y Railway están conectados a
     `academia-qr`.
   - **Sincronización:** al cerrar una tarea en `academia-qr`, aquí `git fetch upstream &&
     git merge upstream/main` (nunca al revés). La guardia de esquema avisa si llegó una tabla
     sin `academy_id`; se adapta con una migración nueva en este repo.
   - **Unión final (B42):** desde `academia-qr`, `git fetch` de este repo, rama `multitenant` en
     `academia-qr` y PR a `main`, solo con auditoría PASS, arnés cruzado verde, ensayo de
     migración y términos 1.2 aprobados.
   - Local aparte: proyecto Compose `academia-qr-mt`, Postgres **5435** y Redis **6382** (alianza-qr usa 5434/6381; el
     panel usa 5442/6389 y 3100/3101). Web y API siguen en 3000/4000: no correr `pnpm dev` de
     los dos repos a la vez (además las cookies de `localhost` no distinguen puertos).

## 3. Diseño de datos (B38)

| Pieza | Decisión |
|---|---|
| Inquilino | Tabla `academies` (uuid, `slug` único = subdominio, nombre, `AcademyStatus` TRIAL/ACTIVE/SUSPENDED/DELETING, plan, tope, fechas de prueba/pago/suspensión, deporte, marca, `reply_to`, `addons` jsonb). CHECKs de slug (3–40, minúsculas, sin `--`, reservados `www demo notificaciones api app admin mail panel registro soporte ayuda status static cdn smtp ftp blog docs`), colores `#rrggbb`, suspendida ⇔ `suspended_at`. |
| Columna | `academy_id uuid NOT NULL DEFAULT alq_current_academy()` en las **35** tablas de academia, con FK a `academies` `ON DELETE RESTRICT ON UPDATE RESTRICT` y un índice que empieza por ella. |
| Globales | `academies`, `plan_catalog_state` (catálogo ACAT1 común) y, desde F41, `trial_signups` (registros de prueba sin confirmar: aún no hay academia; `alq_app` sin permisos, solo funciones). |
| `alq_current_academy()` | El ajuste `app.academy_id` de la transacción (B39 lo fija) o, si no está, **la única academia** (dedicada). Con dos o más y sin ajuste, error `42501`: un pool nunca escribe en una academia adivinada. `SECURITY DEFINER`, `search_path = ''`. |
| Únicos por academia | `(academy_id, username)`, `(academy_id, email)`, `(academy_id, code)` de locales, `(academy_id, document_type, document_number)` de alumnos y apoderados, `(academy_id, receipt_number)`, `(academy_id, client_ref)` de asistencias y pagos, `(academy_id, dedupe_key)`, `(academy_id, idempotency_key)`, `(academy_id, sha256)` de importaciones. |
| Únicos que siguen globales | Hash del refresh token y del token de contraseña (secretos aleatorios) y `license_id` (una licencia se activa en una sola academia). Los demás únicos ya incluyen un id de un padre de la misma academia (`site_id`, `charge_id`…): no necesitan `academy_id`. Las secuencias de recibo ya son por local. |
| Singletons | `subscription_state`, `academy_profile` y `whatsapp_settings` pasan a **una fila por academia** (PK `academy_id`; se quitó `id = 1` y su CHECK). Al insertar una academia, un trigger crea su `subscription_state` (reloj de la prueba) y su `whatsapp_settings`. |
| `legal_publications` | **Por academia** (PK `academy_id, document_id, version`). Desvío de la evaluación, que la dejaba global: guarda cuándo se avisó a las familias de *cada* academia de una nueva política de privacidad. |
| `legal_acceptances`, `subscription_licenses` | Con `academy_id` (aceptaciones y licencias de cada academia). |
| Coherencia entre academias | **Trigger `alq_tenant_guard`** (BEFORE INSERT OR UPDATE en cada tabla de academia): `academy_id` nunca cambia (`23514`) y cada referencia (argumentos `columna, tabla`) debe ser de la misma academia (`23503`). `SECURITY DEFINER` para que con RLS (B39) el padre de otra academia no quede invisible y pase. Cubre también los `site_id` sin FK de `notifications`, `email_outbox` y `audit_logs`. |
| Relleno | La migración `20261216000000_b38_multitenant_base` crea la academia de la instalación (nombre del perfil legal o "Academia", slug provisional `academia`, ACTIVE) y le asigna **todas** las filas existentes con un DEFAULT constante (sin UPDATE: no dispara los triggers de solo inserción) que luego pasa a `alq_current_academy()`. |
| Borrado | `RESTRICT`: una academia con filas no se puede borrar de un golpe. B41 hace exportar → borrar en orden, auditado. |

**Por qué triggers y no FK compuestas:** una FK `(academy_id, x_id) → padre(academy_id, id)`
obliga a declarar las relaciones de Prisma con dos columnas, lo que cambia todas las entradas
`connect` de la API, y el `db:drift` las vería como diferencias si solo vivieran en SQL. El trigger
da la misma garantía en la base, Prisma lo ignora al comparar y la guardia de esquema comprueba
que tenga **todas** las referencias.

**Guardia de esquema** (`packages/database/test/tenant-schema.int.spec.ts`, corre en `test:int` y
en CI): recorre todas las tablas de `public` y falla si una tabla de academia no tiene
`academy_id` con su DEFAULT, FK, índice inicial, RLS y trigger con todas sus referencias, o si
tiene un único "natural" global. Una tabla global nueva exige cambiar este ADR. B39 activa la
comprobación de políticas (`it.todo`).

## 4. Aislamiento en dos capas (B39–B40)

1. **Código:** contexto de academia en `AsyncLocalStorage`; extensión del cliente Prisma que
   agrega `academy_id` a todo `where`/`data` y falla sin contexto (salvo tareas globales
   marcadas). Mientras tanto, B38 usa `currentAcademyId(db)` de `@alq/database` (pregunta a
   `alq_current_academy()`) solo donde antes había `id = 1`; las búsquedas por claves que dejaron
   de ser únicas pasaron a `findFirst` y quedan correctas en dedicada; B39 les pone el filtro.
2. **Base:** quitar `BYPASSRLS` a `alq_app`, políticas `USING/WITH CHECK (academy_id =
   current_setting('app.academy_id')::uuid)`, `set_config(..., true)` por transacción y rol
   `alq_ops` (con `BYPASSRLS`) solo para cron globales, respaldo y Panel.
3. **Resolución (B40):** subdominio → `proxy.ts` → cabecera interna `X-Academy` → caché Redis
   60 s → suspensión (salvo "Mi plan") → sesiones y tokens con `academy_id`.

## 5. Consecuencias

- **Dedicada sin cambios de comportamiento:** con una sola academia todo se resuelve solo; la
  licencia ALQL1 sigue mandando. Las 353 e2e de la API y las 92 de la base pasan sin tocar la
  lógica de negocio.
- **Pool aún no es seguro:** hasta B39 no hay políticas ni filtros por academia en las
  consultas. Nada de este repo se despliega hasta B42.
- Cada tabla nueva (aquí o llegada de `academia-qr`) necesita `academyId` + relación + índice,
  `alq_tenant_guard` con sus referencias y RLS; sus únicos naturales empiezan por `academy_id`.
- El slug `academia` es provisional; B40 pone el real (dedicada: el `INSTANCE_ID`).
- Riesgos y mitigaciones: los de la sección 3.7 de la evaluación (fuga de datos de menores,
  vecino ruidoso, caída común, migración de dedicadas, desfase con `academia-qr`, términos 1.2,
  costo de `set_config`).

## 6. Fases (roadmap, tareas correlativas)

| Tarea | Contenido |
|---|---|
| **ADR + B38** | Este documento; base multitenant (sección 3) |
| B39 | Contexto, extensión Prisma, RLS con políticas, roles `alq_app`/`alq_ops`, arnés de pruebas cruzadas por endpoint |
| B40 | Subdominio, `X-Academy`, caché, suspensión, sesiones ligadas a la academia, slug real |
| B41 | Redis con prefijo `a:{id}:`, cron por academia, outbox y remitente, archivos `academies/<id>/`, QR v2, exportación/importación y borrado por academia |
| F40 + F41 | Web por subdominio con marca desde la API, suspensión, "Mi plan", escáner QR v2; registro con prueba inmediata |
| PB14 + PF13 | API de aprovisionamiento en el Panel |
| B42 | Comodín DNS, entorno pool en Railway, migración dedicada → pool, legales 1.2, auditoría final, unión con `academia-qr` |

## 7. Estado

- **B39 (17-dic-2026):** capas 1 y 2 hechas — `docs/modules/b39-tenant-isolation.md`. Diferencias con la sección 4: `app.academy_id` se fija por conexión en cada préstamo del pool (no `set_config(..., true)` por transacción: mismo efecto, una ida y vuelta solo al cambiar de academia; exige conexión directa) y las políticas usan `alq_current_academy()` (con el respaldo de la academia única en dedicada). La extensión no reescribe `data` con relaciones (usa el DEFAULT + WITH CHECK).
- **B40 (15-dic-2026):** subdominio, suspensión y sesiones ligadas a la academia — `docs/modules/b40-subdomain.md`. Un solo código con `TENANCY_MODE` (`dedicated` por defecto, `pool`). Diferencias con la sección 4: la API no confía en que la web sea la única barrera (el `aid` y el origen se comparan con el subdominio) y las consultas agrupadas de Prisma se separan por academia.
- **B41 (15-dic-2026):** Redis, cron, correo, archivos, QR v2 y exportar/importar/borrar por academia — `docs/modules/b41-academy-services.md`. Diferencias: el cron global no usa `alq_ops` (la API pregunta qué academias tienen trabajo con funciones SECURITY DEFINER que solo dan id, subdominio y nombre, y trabaja en cada una bajo RLS) y hay una tabla nueva por academia, `academy_jobs`. Los QR de una dedicada trasladada siguen valiendo (`academies.qr_legacy_public_key`).
- **F40 + F41 (17-dic-2026):** web por subdominio y prueba inmediata — `docs/modules/f40-f41-pool-web.md`. Diferencias: la web de un pool es otro build (`NEXT_PUBLIC_POOL_BASE_HOST`), porque las páginas estáticas de una dedicada no pueden llevar la marca de cada academia; la prueba se crea al confirmar el correo y no al enviar el formulario; `trial_signups` es una tabla global nueva.
- **PB14 (17-dic-2026):** API de aprovisionamiento para el Panel — `docs/modules/pb14-provisioning.md`. Diferencias: el Panel no usa `alq_ops` ni se conecta a la base; da órdenes firmadas (Ed25519) a la API y esta escribe `academies` solo con funciones SECURITY DEFINER. El pool guarda solo la clave pública.
- **B42 (17-dic-2026):** salida — `docs/modules/b42-pool-release.md`. Diferencias: un pool conserva siempre una academia interna cerrada (`pool-interno`) para que `alq_current_academy()` nunca pueda adivinar; cada plan tiene una cantidad de correos al mes; el archivo de una academia sale cifrado.
