# F40 + F41 · Web por academia y prueba inmediata — repo `academia-qr-mt`

**Alcance (ADR-0001 §6, fases 6 y 8).** En un *pool*, cada subdominio abre la web de su academia con su marca, y el sitio crea la prueba gratis sola. Una instalación dedicada no cambia: páginas estáticas, marca del build, licencias ALQL1 y registro por correo.

## F40 · Web
- **Un código, dos modos (al compilar):** `NEXT_PUBLIC_POOL_BASE_HOST=acadexy.app` (sin protocolo) = web del pool; vacío = dedicada. La API necesita a la vez `TENANCY_MODE=pool` y `APP_URL=https://acadexy.app`. En el pool las páginas se arman en cada visita (`no-store`).
- **`src/proxy.ts`:** borra el `X-Academy` del navegador y escribe el del `Host` (una sola etiqueta bajo el dominio base, válida y no reservada). Host desconocido: la API responde 404 y las páginas dicen "No encontramos esta academia". `app.<base>` = host de servicio: solo `/api/v1/trial-signups` y `/confirm`. `/healthz` responde con cualquier host.
- **Marca:** `GET /academy/brand` (pública) sale de la fila de `academies`; lo que falte se deduce del nombre (`academyBrandOf`). La web la guarda 60 s en memoria (404: 5 s); con la API caída usa la última conocida. Todo lo que llega se valida (`AcademyBrandSchema`): el color termina en un `<style>`. En pantallas: **`useBrand()`**, nunca `BRAND`.
- **Copia sin conexión:** las pantallas guardadas por el service worker conservan la marca del día en que se guardaron; con Internet la piden de nuevo y se corrigen solas.
- **Íconos y manifiesto:** `/icon`, `/apple-icon` y `/pwa/*` van a `/marca/[file]` por una reescritura de `next.config.ts` (solo pool), con iniciales y color de la academia.
- **Logo:** `GET /academy/logo` → 302 a una dirección firmada del bucket privado. `academies.logo_path` solo acepta `academies/<id>/brand/<archivo>.(jpg|png|webp)` (CHECK). Lo sube el Panel (PB14, `pb14-provisioning.md`).
- **"Mi plan" y suspensión en pool:** sin "Activar licencia" ni historial; textos de "contratar un plan", dirección de la academia en vez del código de instalación, y sin decir que el sistema se apaga (las familias siguen entrando hasta el borrado).
- **Escáner:** `checkQrForAcademy` (mismas reglas que la API), aviso "Es el QR de otra academia" y lector USB con `ALQR2`.
- **Correos:** cabecera y botones con el color de la academia.
- **Crédito y versión:** "Un producto de Acadexy.app · Versión X" (`ProductCredit`) en el ingreso, el menú del personal, el portal y las páginas legales, en los dos modos. La versión se cambia **solo** en `APP_VERSION` (`packages/shared/src/product.ts`).

## F41 · Prueba inmediata
1. `/registro` → `POST /api/registro` (Turnstile) → el servidor del sitio llama a `https://app.acadexy.app/api/v1/trial-signups` con un secreto.
2. La API guarda el registro **24 h** en `trial_signups` y envía un enlace al correo del administrador. Nada existe todavía.
3. El enlace abre `/registro/confirmar#<token>` (fragmento: no llega a ningún registro). El botón crea la academia: `academies` en TRIAL (7 días desde ese momento), administrador, datos de facturación y auditoría, en una sola transacción. El registro pendiente pierde sus datos personales.
4. El navegador pasa a `https://<slug>.acadexy.app/restablecer-contrasena` para elegir la contraseña. Nadie más la conoce.

- **Base:** `trial_signups` es global (no hay academia) y `alq_app` no tiene ningún permiso sobre ella: solo las funciones `alq_trial_signup_open` / `_take` / `alq_trial_signups_purge` (SECURITY DEFINER). La API sigue sin poder escribir `academies`.
- **Subdominio:** el que escribió la persona (ocupado → error en ese campo) o uno propuesto con su nombre corto (`sur-norte`, `sur-norte-2`…).
- **Límites:** 5 por hora por IP, 3 por hora por correo, `TRIAL_SIGNUPS_PER_DAY` (30) en total, y una prueba por documento.
- **Respaldo:** si el pool no responde, no está configurado, el documento ya tiene academia o el correo falla, el registro sigue por el camino de siempre (correo y bandeja del Panel). Gafda recibe siempre el registro; si la prueba se creó sola, el asunto dice "prueba automática" y `preferredSubdomain` trae el subdominio dado (contrato `acadexy.signup/1` sin cambios).

| Dónde | Variable | Valor |
|---|---|---|
| API (pool) | `TRIAL_SIGNUP_TOKEN` | secreto ≥ 32 (`openssl rand -base64 48`) |
| API (pool) | `TRIAL_SIGNUPS_PER_DAY`, `SITE_URL` | opcionales (30; `APP_URL`) |
| Cloudflare Pages | `POOL_API_URL` | `https://app.acadexy.app` |
| Cloudflare Pages | `POOL_SIGNUP_TOKEN` | el mismo secreto |

## Probarlo en la PC
`apps/api/.env`: `TENANCY_MODE=pool`, `APP_URL=http://localhost:3000`. `apps/web/.env.local`: `NEXT_PUBLIC_POOL_BASE_HOST=localhost:3000`. `pnpm dev` y abrir `http://academia.localhost:3000`. Prueba completa y automática: `node scripts/pool-smoke.mjs` (base `*_test` o `*_e2e`; deja `.next` compilado en modo pool).

## Límites (siguientes tareas)
- **PB14 (hecho, `pb14-provisioning.md`):** subir el logo, editar marca y nombre; al cambiar algo, la web lo muestra en ≤ 60 s. Las pruebas automáticas llegan al Panel como un registro más: debe reconocer que ya tienen academia y no crear otra instalación. Borrado de pruebas no pagadas.
- **B42, antes de poner `POOL_SIGNUP_TOKEN` en producción:** el aviso de privacidad del registro (`registro-1.0`) debe decir que los datos también se guardan en el sistema (24 h sin confirmar), y el abogado debe aprobarlo; las preguntas frecuentes del sitio aún dicen "su propia instalación y base de datos" y "apagamos tu sistema"; DNS `*.acadexy.app` (incluye `app`); ampliar la regla de límite de Cloudflare a `/api/registro/confirmar`.
- El nombre de la academia que escribe el visitante viaja en el correo de confirmación (texto escapado, 80 caracteres).
