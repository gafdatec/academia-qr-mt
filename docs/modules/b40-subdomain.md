# B40 · Academia por subdominio, suspensión y sesiones ligadas — repo `academia-qr-mt`

**Alcance (ADR-0001 §4, fase 4):** en un *pool*, el subdominio decide la academia de cada petición. Una instalación dedicada (lo que se vende hoy) se comporta igual que antes.

## Dos modos (`TENANCY_MODE`)
| | `dedicated` (por defecto) | `pool` |
|---|---|---|
| Academia | la de la instalación: `DEPLOYMENT_ACADEMY_SLUG`, si no `INSTANCE_ID`, si no `academia` | la de `X-Academy: <slug>` en cada petición |
| `X-Academy` | se ignora | obligatoria (salvo `@WithoutAcademy()`: salud) |
| `APP_URL` | la dirección de la academia | la base: `https://acadexy.app` → `https://<slug>.acadexy.app` |
| Plan | licencia ALQL1 | fila de `academies` (la escribe el Panel, PB14) |
| No admite | — | `DEPLOYMENT_ACADEMY_SLUG`, `LICENSE_TOKEN`, `LICENSE_DELIVERY_TOKEN` (la API no arranca) |

## Piezas
- `AcademyContextMiddleware` → `AcademyDirectory.resolve(slug)`: Redis `academy:slug:<slug>` (60 s; desconocidos 10 s) con respaldo en Postgres (`alq_academy_id`, sin migración nueva). El alcance ya no cambia dentro de la petición (`bindAcademy` y `runInRequestScope` se eliminaron).
- `AcademyGuard` (primer guardia): subdominio ausente, inválido, desconocido o `DELETING` → el mismo 404 `ACADEMY_NOT_FOUND`; base caída → 503, nunca 404.
- `OriginGuard`: en un pool solo acepta el origen del subdominio de esa academia.
- `AuthGuard`: el `aid` del token debe ser la academia de la petición, si no 401. Refresco, cierre de sesión y restablecer contraseña ya quedan limitados por RLS a la academia del subdominio.
- `academyUrl(config)`: único origen de los enlaces (contraseña, privacidad, constancias). Nunca usar `config.APP_URL` para un enlace (`tenant-sources.spec.ts`).
- Plan y suspensión en pool (`pool-plan.ts`): pagado = estado distinto de TRIAL + `plan` + `paid_until`; si falta algo, sigue el reloj de la prueba (nunca acceso gratis por una fila incompleta). 7 días de gracia. Tope: `student_limit` o el del catálogo. `SUSPENDED` corta al personal de inmediato (402, salvo "Mi plan"); las familias siguen. Cambios visibles en ≤ 60 s.
- Documentos legales en pool: el plazo de 14 días cuenta desde `trial_ends_at` (o la creación) cuando hay plan pagado.
- Caché por academia: `academyKey()` = `a:<academyId>:…` en `sub:state` y en el panel (`dash:v2`), que en un pool se habrían mezclado.
- `deploy-db.mjs`: en dedicada cambia el slug provisional `academia` por `INSTANCE_ID` (una vez, solo si es la única academia; reservados como `demo` lo conservan).

## Agrupado de Prisma (`tenant-batching.ts`)
Prisma encola los `findUnique` y los `$transaction([...])` de un tick y los despacha **todos** en el contexto de la primera consulta. Con dos academias en el mismo tick, la segunda corría con `app.academy_id` de la primera: RLS respondía vacío (una sesión válida daba 401). No era una fuga de lecturas, pero en un pool fallaba al azar. Ahora la clave del lote lleva la academia y cada lote corre en el contexto de quien lo creó. Usa dos internos del runtime de Prisma: si una actualización los cambia, la API no arranca y `tenant-rls.int.spec.ts` ("same tick") falla.

## Contrato para F40 (web)
`proxy.ts` debe **borrar** cualquier `X-Academy` del navegador, leer el subdominio del host y escribir la suya (`ACADEMY_HEADER`, `ACADEMY_SLUG_RE` de `@alq/shared`). La API no tiene dominio público. Falsificar la cabecera no da acceso: la sesión, el origen y RLS siguen siendo de una sola academia.

## Límites (siguientes tareas)
- **B41 (hecho, `b41-academy-services.md`):** en un pool los correos salen solo con `POST /cron/email` + `X-Academy` (sin envío inmediato); los cron se llaman una vez por academia; faltan el prefijo del resto de claves de Redis (deuda por alumno: uuid; límites por IP y por correo: compartidos), remitente por academia, archivos y QR v2. `STORAGE_DRIVER=local` arma las URL con `APP_URL`.
- **PB14 (hecho, `pb14-provisioning.md`):** al cambiar plan o estado, borrar `a:<id>:sub:state` y `academy:slug:<slug>` para no esperar 60 s.
- Un pool se despliega con `docs/deploy/pool.md` (B42).
