# Despliegue del sitio Acadexy en Cloudflare Pages (F30)

> Sitio de venta del producto Acadexy (`apps/site`, `@alq/site`), exportado como HTML estático (`output: 'export'`) y servido desde Cloudflare Pages. No hay servidor Node; los headers, redirecciones y caché viven en `apps/site/public/_headers` (formato Pages) y se copian a `out/` en el build.

## Configuración del proyecto Pages

| Ajuste | Valor |
|---|---|
| Repositorio | `gafdatec/academia-qr` |
| Rama de producción | `main` |
| Directorio raíz | `/` (raíz del monorepo) |
| Comando de build | `pnpm install --frozen-lockfile --filter "@alq/site..." && pnpm --filter @alq/shared build && pnpm --filter @alq/site build` |
| Directorio de salida | `apps/site/out` |
| Variables de entorno (Build) | `SKIP_DEPENDENCY_INSTALL=1`, `NEXT_PUBLIC_SITE_URL=https://acadexy.app`, `NEXT_PUBLIC_SITE_INDEXING=on`, `NEXT_PUBLIC_DEMO_URL=` (vacío) |
| Node version | Desde `.nvmrc` (24 LTS) |
| pnpm version | Desde `packageManager` en `package.json` raíz |

**Notas:**
- El comando de build instala solo `@alq/site` y sus dependencias de workspace (`@alq/shared`), luego compila shared y el sitio. `SKIP_DEPENDENCY_INSTALL=1` evita que Pages intente instalar de nuevo.
- `NEXT_PUBLIC_DEMO_URL` queda vacío: el botón "Pedir demostración" abre WhatsApp. Cuando haya demo pública (vídeollamada, no deploy), se pondrá la URL y se redespliega.
- La versión de Node la toma Pages de `.nvmrc`; pnpm de `packageManager` en el `package.json` raíz.

## Dominios personalizados

| Dominio | Tipo | Configuración |
|---|---|---|
| `acadexy.app` | Apex | Custom domain en Pages, HTTPS automático |
| `www.acadexy.app` | www | Custom domain en Pages, **Redirect Rule 308** en Cloudflare Zone (`www.acadexy.app` → `acadexy.app`, preserva path y query) |

La redirección `www → apex` es una **Redirect Rule de zona de Cloudflare** (308, permanente), no código. En Pages no se configura `www` como alias; cada dominio es un custom domain independiente y la regla de zona hace el 308.

**Importante:** Los custom domains (`acadexy.app` y `www.acadexy.app`) solo deben añadirse en Pages **después** de que esta tarea (F30) esté fusionada en `main` y el primer deploy de producción haya completado exitosamente. Añadirlos antes puede causar validaciones fallidas o certificados incorrectos.

## Headers de seguridad (`_headers`)

**Fuente única:** `apps/site/public/_headers` (formato Pages). Se copia a `out/_headers` en el build y Pages lo aplica.

- `/*` → CSP, HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin`, `Cache-Control: public, max-age=0, must-revalidate`.
- `/_next/static/*` y `/fotos/*` → `! Cache-Control` (desanexa el header heredado) y luego `Cache-Control: public, max-age=31536000, immutable`.
- `https://*.pages.dev/*` y `https://*.acadexy.pages.dev/*` → `X-Robots-Tag: noindex` (todos los previews `*.pages.dev` y `*.acadexy.pages.dev` nunca se indexan).

El CSP (desde F32 permite `https://challenges.cloudflare.com` en `script-src` y `frame-src` para Turnstile del registro) es idéntico al del `Caddyfile` (ver `apps/site/Caddyfile`). Una prueba unitaria (`apps/site/src/lib/headers.spec.ts`) parsea ambos archivos y falla si difieren en CSP, HSTS, Permissions-Policy o cualquier otro header de seguridad, y verifica que existan las reglas noindex de `pages.dev` y las reglas de caché inmutable.

**El Docker local (Caddy) nunca sirve `_headers`**: el `Caddyfile` tiene `hide _headers` en `file_server`.

## Cambiar variables `NEXT_PUBLIC_*` y redesplegar

1. Edita la variable en la configuración del proyecto Pages (Settings → Environment variables).
2. Dispara un nuevo deploy (Deployments → Retry deployment o push a `main`).
3. Verifica en `https://acadexy.app` que el cambio está vivo (p.ej. `NEXT_PUBLIC_SITE_INDEXING=on` → `robots.txt` permite rastreo y `sitemap.xml` no está vacío).

## Web Analytics / Rocket Loader / Email Obfuscation / Zaraz

**DEBEN permanecer DESACTIVADOS** (OFF) en la zona de Cloudflare. El CSP bloquea scripts de terceros (`script-src 'self' 'unsafe-inline'` sin nonces por-request en sitio estático). Activar Web Analytics, Rocket Loader, Email Obfuscation (que inyecta scripts para ofuscar emails) o Zaraz inyectaría scripts que violan el CSP y romperían el sitio.

## Preview deployments (PRs / ramas)

Los deploys de preview (`*.pages.dev` y `*.acadexy.pages.dev`) reciben automáticamente `X-Robots-Tag: noindex` vía las reglas `https://*.pages.dev/*` y `https://*.acadexy.pages.dev/*` en `_headers`. No se indexan en buscadores.

## CI / Verificación local

El script `scripts/verify-f30.sh` (ejecutado desde la raíz del repo) hace lo siguiente en estado limpio:

1. `pnpm install --frozen-lockfile --filter "@alq/site..." && pnpm --filter @alq/shared build && pnpm --filter @alq/site build` con `NEXT_PUBLIC_SITE_INDEXING=on`.
2. Comprueba que `out/_headers` existe e iguala `public/_headers`.
3. Comprueba que `out/index.html` **no** tiene `noindex`.
4. Comprueba que `out/robots.txt` permite rastreo y apunta a `https://acadexy.app/sitemap.xml`.
5. Comprueba que `out/404.html` existe.
6. Ejecuta la spec de headers (`pnpm --filter @alq/site test`) y verifica que pasa.

Definición de hecho (desde raíz limpia):
```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build && bash scripts/verify-f30.sh
```
## Registro de academias (B28): Function `/api/registro`

La carpeta `functions/` de la raíz del repo (raíz del proyecto Pages) agrega `POST /api/registro`. Pages la compila en cada despliegue; el resto del sitio sigue siendo estático (solo esa ruta cuenta en el cupo de Functions). Código y detalle: `docs/modules/b28-signup-intake.md`.

**Una sola vez, antes de publicar el formulario (F32):**

1. **Turnstile** (Cloudflare → Turnstile → *Add widget*, gratis): nombre `acadexy-registro`, hostnames `acadexy.app` y `www.acadexy.app`, modo *Managed*. Copia la *Site key* (pública) y la *Secret key*.
2. **Resend** → *API Keys* → *Create*: nombre `acadexy-site`, permiso **Sending access**, dominio **solo `notificaciones.acadexy.app`**. Es una clave aparte de la de las academias: si se filtra, se revoca sin tocar ninguna instalación. Pégala directo en Pages, nunca en el chat ni en el repo.
3. Pages → proyecto `acadexy` → *Settings* → *Variables and Secrets* → **Production**:

| Variable | Tipo | Valor |
|---|---|---|
| `RESEND_API_KEY` | Secreto | clave `acadexy-site` |
| `TURNSTILE_SECRET_KEY` | Secreto | *Secret key* del widget |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Texto | *Site key* del widget (se usa al compilar, F32) |
| `ALLOWED_ORIGINS` | Texto | `https://acadexy.app,https://www.acadexy.app` |
| `SIGNUP_MAIL_FROM` | Texto | `Acadexy <registro@notificaciones.acadexy.app>` |
| `SIGNUP_MAIL_TO` | Texto | `gafdatec@gmail.com` |

4. *Deployments* → *Retry deployment* (o un push a `main`). Sin alguna variable, la Function responde 503 y el formulario ofrece WhatsApp.
5. **Límite por IP (obligatorio antes de publicar el formulario, auditoría B28-A M-1):** zona `acadexy.app` → *Security* → *WAF* → *Rate limiting rules* (el plan Free trae 1 regla): ruta igual a `/api/registro`, método POST, 5 solicitudes cada 10 s por IP → bloquear 10 s. Desde B31 la misma regla cubre también `/api/panel/registros` (ver § Bandeja del panel).

**Prueba local de punta a punta:** `pnpm --filter @alq/shared build && pnpm --filter @alq/site build` y luego `pnpm dlx wrangler@4 pages dev apps/site/out --binding TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA ...` con las claves de prueba de Turnstile (sitio `1x00000000000000000000AA`, siempre pasa) y `ALLOWED_ORIGINS=http://localhost:8788,https://example.com` (con las claves de prueba, Turnstile responde el hostname `example.com`). Sin `RESEND_API_KEY` real responde 502 (esperado).

**Cupo de Resend:** el plan gratis (100/día, 3 000/mes) se comparte con la primera academia; al pasar a Pro (US$20) desaparece el tope diario.

## Catálogo firmado (B30): Function `/api/catalogo` + KV

`GET /api/catalogo` lee el catálogo de planes que el **Panel Acadexy** firma (ACAT1, con la misma clave de las licencias) y sube a **Workers KV**; comprueba la firma con `LICENSE_PUBLIC_KEY` y devuelve los precios y topes vigentes hoy (Lima) y los cambios programados. El sitio los muestra en lugar de los del código y cada instalación descarga lo mismo una vez al día (tarea `maintenance`). Sin catálogo publicado responde 404 y todos siguen con el catálogo del código. Detalle: `docs/modules/b30-plan-catalog.md`.

**Una sola vez (después de desplegar B30):**

1. **Crear el espacio KV.** Panel de Cloudflare → menú izquierdo **Storage & databases** → **Workers KV** (o https://dash.cloudflare.com/?to=/:account/workers/kv/namespaces) → **Create instance** → nombre `acadexy-catalog` → **Create**. En la lista aparece con su **ID** (32 caracteres hexadecimales): cópialo, es el `CLOUDFLARE_KV_NAMESPACE_ID` del panel (no es secreto).
2. **Conectar el KV al sitio.** **Workers & Pages** → proyecto `acadexy` → **Settings** → **Bindings** → **Add** → **KV namespace** → *Variable name* `CATALOG_KV` → *KV namespace* `acadexy-catalog` → **Save**. Hazlo en **Production** (en *Preview* solo si pruebas ramas).
3. **Clave pública en el sitio.** En el mismo proyecto → **Settings** → **Variables and Secrets** → **Production** → **Add** → tipo *Text*, nombre `LICENSE_PUBLIC_KEY`, valor = la clave pública de licencias (la misma `LICENSE_PUBLIC_KEY` de las instalaciones; si no la tienes a mano: `node scripts/license/keygen.mjs --show-public <ruta del .pem>`). Opcional: `CATALOG_KV_KEY` (por defecto `catalog`, debe coincidir con el panel).
4. **Redesplegar:** **Deployments** → último despliegue → **⋯** → **Retry deployment** (los bindings y variables solo aplican a despliegues nuevos). Comprueba `https://acadexy.app/api/catalogo`: antes de publicar responde `{"ok":false,"message":"Sin catálogo publicado."}` (404); con 503 falta el binding o la clave.
5. **ID de la cuenta** (para el panel): **Workers & Pages** → *Overview*, columna derecha **Account ID** (también va en la URL del panel de Cloudflare). No es secreto.
6. **Token para el panel.** Icono de perfil → **My Profile** → **API Tokens** → **Create Token** → **Custom token** → *Get started*:
   - *Token name*: `acadexy-panel-catalog`.
   - *Permissions*: **Account** · **Workers KV Storage** · **Edit** (solo esa fila).
   - *Account Resources*: **Include** · tu cuenta.
   - *TTL*: hasta dentro de 1 año (anota la fecha para renovarlo).
   - **Continue to summary** → **Create Token** → copia el valor (se muestra **una sola vez**). Cloudflare no permite limitar el token a un solo espacio KV: por eso es un token aparte, solo con permiso de KV, y vive en un archivo de tu PC, nunca en el chat ni en el repo.
7. **En la PC de Gafda (WSL)**, guarda el token y la clave de licencias para el panel:
   ```bash
   install -m 700 -d ~/.acadexy/keys
   read -rs CF && printf '%s' "$CF" > ~/.acadexy/keys/cloudflare-kv.token && unset CF && chmod 600 ~/.acadexy/keys/cloudflare-kv.token
   cp /ruta/de/gafdatec-license.pem ~/.acadexy/keys/gafdatec-license.pem && chmod 600 ~/.acadexy/keys/gafdatec-license.pem
   ```
   y en `~/projects/acadexy-panel/apps/api/.env`:
   ```
   LICENSE_PRIVATE_KEY_FILE=/home/aore/.acadexy/keys/gafdatec-license.pem
   CLOUDFLARE_ACCOUNT_ID=<Account ID>
   CLOUDFLARE_KV_NAMESPACE_ID=<ID de acadexy-catalog>
   CLOUDFLARE_API_TOKEN_FILE=/home/aore/.acadexy/keys/cloudflare-kv.token
   CATALOG_KV_KEY=catalog
   ```
   Reinicia la API del panel. En **Planes** la tarjeta del catálogo debe mostrar la clave pública igual a `LICENSE_PUBLIC_KEY` y **Publicar** activo.
8. **Primera publicación:** Panel → **Planes** → **Publicar** → revisa la vista previa → **Firmar y publicar**. En menos de 5 minutos `https://acadexy.app/api/catalogo` responde `ok: true` con la versión 1; el sitio muestra esos precios y cada instalación los toma en su tarea diaria (o al reiniciarse).

**Instalaciones (Railway):** no necesitan variables nuevas (`CATALOG_URL` ya apunta a `https://acadexy.app/api/catalogo` y usan su `LICENSE_PUBLIC_KEY`). Solo aceptan versiones mayores a la última; un catálogo con otra firma se ignora (`last_result = INVALID` en `plan_catalog_state`).

## Bandeja del panel (B31): KV `acadexy-inbox` + Function `/api/panel/registros`

Con esto los registros llegan solos al **Panel Acadexy** (sin abrir el correo, que sigue llegando como respaldo). La Function de `/api/registro` cifra el registro con la **clave pública del panel** y lo guarda 7 días en KV; el panel lo recoge con un token. Cloudflare nunca puede leerlo. Detalle: `docs/modules/b31-signup-inbox.md`. **Hazlo después de PB6** (el panel genera la clave y el token); sin estos pasos el sitio funciona igual que antes.

1. **En la PC de Gafda (WSL)**, genera la clave y el token del panel (PB6): `cd ~/projects/acadexy-panel && pnpm --filter @acp/api inbox:keygen`. Crea `~/.acadexy/keys/inbox-private.pem` y `~/.acadexy/keys/inbox-pull.token` (chmod 600, nunca salen de tu PC) y muestra dos valores **que no son secretos**: `INBOX_PUBLIC_KEY` y `PANEL_INBOX_TOKEN_SHA256`.
2. **Crear el espacio KV:** **Storage & databases** → **Workers KV** → **Create instance** → nombre `acadexy-inbox` → **Create** (aparte del catálogo).
3. **Conectarlo al sitio:** **Workers & Pages** → `acadexy` → **Settings** → **Bindings** → **Add** → **KV namespace** → *Variable name* `SIGNUP_INBOX_KV` → `acadexy-inbox` → **Save** (Production).
4. **Variables:** **Settings** → **Variables and Secrets** → **Production** → **Add**: `INBOX_PUBLIC_KEY` tipo *Text* (pega el valor del paso 1) y `PANEL_INBOX_TOKEN_SHA256` tipo *Secret* (es solo el hash del token, pero así no se muestra).
5. **Ampliar la regla de límite:** zona `acadexy.app` → **Security** → **Security rules** → regla `registro` → **Edit** → **Edit expression**:
   ```
   (http.request.uri.path in {"/api/registro" "/api/panel/registros"})
   ```
   Mismo resto (IP, 5 solicitudes cada 10 s, Block 10 s) → **Save**. En Free la regla solo puede usar la ruta, por eso cubre todos los métodos.
6. **Redesplegar:** **Deployments** → último → **⋯** → **Retry deployment**.
7. **Comprobar:** `curl -s -o /dev/null -w '%{http_code}\n' https://acadexy.app/api/panel/registros` responde **401** (configurado, sin token). 404 = falta el binding o el hash. Luego en el panel → **Registros** → **Revisar ahora**: "Bandeja conectada". Haz un registro de prueba en `/registro`: en menos de 2 minutos aparece en la bandeja del panel.

**Cambiar la clave o el token:** vuelve a correr `inbox:keygen --rotate` en el panel y repite el paso 4 + Retry deployment. Los registros cifrados con la clave anterior que sigan en KV quedan sin abrir hasta caducar (7 días): impórtalos desde el correo.

## Entrega de licencias (B32): KV `acadexy-licenses` + Function `/api/licencia`

`GET /api/licencia?instance=<id>` entrega a **una** instalación la licencia que el Panel Acadexy selló para ella (texto cifrado: Cloudflare no ve el documento del cliente) y `POST` guarda lo que la instalación hizo con ella, para que el panel cierre su pendiente. Se autentica con el token de entrega de cada instalación (el panel escribe su SHA-256 junto a la licencia). Sin el binding responde 404 y todo sigue como antes (copiar, correo, WhatsApp). Detalle: `docs/modules/b32-license-delivery.md`.

**Una sola vez (después de desplegar B32 y PB8):**

1. **Crear el espacio KV.** **Storage & databases** → **Workers KV** → **Create instance** → nombre `acadexy-licenses` → **Create**. Copia su **ID** (32 hexadecimales): es `CLOUDFLARE_LICENSE_KV_NAMESPACE_ID` del panel (no es secreto).
2. **Conectar el KV al sitio.** **Workers & Pages** → proyecto `acadexy` → **Settings** → **Bindings** → **Add** → **KV namespace** → *Variable name* `LICENSE_KV` → *KV namespace* `acadexy-licenses` → **Save** (en **Production**).
3. **Límite por IP:** zona `acadexy.app` → *Security* → *WAF* → *Rate limiting rules* → edita la regla `registro` y agrega la condición **O** ruta igual a `/api/licencia` (cada instalación hace 1 GET y a lo más 1 POST por día).
4. **Redesplegar:** **Deployments** → último → **⋯** → **Retry deployment**. Comprueba `curl -i "https://acadexy.app/api/licencia?instance=prueba"` → `404 Sin licencia publicada.` (con 404 `No encontrado.` falta el binding).
5. **Panel (WSL):** `pnpm --filter @acp/api license:keygen` y en `~/projects/acadexy-panel/apps/api/.env`:
   ```
   LICENSE_DELIVERY_KEY_FILE=/home/aore/.acadexy/keys/license-delivery.key
   CLOUDFLARE_LICENSE_KV_NAMESPACE_ID=<ID de acadexy-licenses>
   ```
   (usa el mismo `CLOUDFLARE_ACCOUNT_ID` y el mismo token de KV del catálogo). Reinicia la API: en **Cobros → (instalación) → Licencia** aparece "Entrega automática activa" y el botón **Token de entrega**.
6. **Cada instalación:** copia su **Token de entrega** del panel a Railway (servicio `api` → `LICENSE_DELIVERY_TOKEN`) y redespliega. Desde ahí cada licencia emitida llega sola en su tarea diaria (o al reiniciar la API).

## Consulta de comprobantes (B33): KV `acadexy-receipts` + Function `/api/comprobantes`

`/comprobantes` deja que el cliente de Gafda consulte y descargue durante un año su factura, boleta o nota de crédito electrónica (obligación del SEE-Del contribuyente). El **Panel Acadexy** (PB12) sella cada comprobante aceptado y lo deja en KV; `POST /api/comprobantes` lo abre con el secreto `RECEIPT_PEPPER` solo si el comprador escribe bien la serie y número, la fecha, el total y su DNI/RUC. Sin el binding o el secreto responde 503 ("no está disponible") y el resto del sitio sigue igual. Detalle: `docs/modules/b33-receipt-lookup.md`.

**Una sola vez (después de desplegar B33 y con PB12 en el panel):**

1. **Crear el espacio KV** (si aún no existe): **Storage & databases** → **Workers KV** → **Create instance** → nombre `acadexy-receipts` → **Create**. Su **ID** va en el panel como `CLOUDFLARE_RECEIPT_KV_NAMESPACE_ID`.
2. **Conectar el KV al sitio:** **Workers & Pages** → proyecto `acadexy` → **Settings** → **Bindings** → **Add** → **KV namespace** → *Variable name* `RECEIPT_KV` → *KV namespace* `acadexy-receipts` → **Save** (en **Production**).
3. **Secreto:** **Settings** → **Variables and Secrets** → **Add** → tipo **Secret**, nombre `RECEIPT_PEPPER`, valor = contenido de `~/.acadexy/keys/receipt-pepper.key` del panel (en WSL: `cat ~/.acadexy/keys/receipt-pepper.key`; cópialo tú, nunca al chat) → **Save** (Production). `ALLOWED_ORIGINS` ya existe desde B28.
4. **Límite por IP:** zona `acadexy.app` → **Security** → **Security rules** → regla `registro` → **Edit** → **Edit expression** y agrega **O** ruta igual a `/api/comprobantes` (protege contra quien intente adivinar comprobantes).
5. **Redesplegar:** **Deployments** → último → **⋯** → **Retry deployment**.
6. **Comprobar:** abre `https://acadexy.app/comprobantes` y consulta un comprobante publicado (en beta: en el panel, comprobante aceptado → **Publicar**; dura 7 días). `curl -s -o /dev/null -w '%{http_code}\n' -X POST https://acadexy.app/api/comprobantes` responde **403** (configurado; sin `Origin`). 503 = falta el binding o el secreto.

**Cambiar el secreto:** `receipt:keygen --rotate` en el panel, repite el paso 3 + Retry deployment; las copias anteriores dejan de abrirse hasta que el panel las vuelve a publicar (su ronda horaria lo hace con las de producción).

## Prueba inmediata (F41): `/api/registro` + `/api/registro/confirmar`

**No configurar hasta B42** (pool desplegado, DNS `*.acadexy.app` y aviso de privacidad del registro aprobado). Sin estas variables el registro funciona como siempre.

1. Pages → *Settings* → *Variables and Secrets* (Producción): `POOL_API_URL=https://app.acadexy.app` (texto) y `POOL_SIGNUP_TOKEN` (**secreto**, el mismo valor que `TRIAL_SIGNUP_TOKEN` de la API del pool). Retry deployment.
2. **Límite por IP:** agrega a la regla `registro` la ruta `/api/registro/confirmar`.
3. **Comprobar:** `curl -s -o /dev/null -w '%{http_code}\n' -X POST https://acadexy.app/api/registro/confirmar` responde **403** (configurado); 503 = faltan las variables.
