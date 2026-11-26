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

El CSP es idéntico al del `Caddyfile` (ver `apps/site/Caddyfile`). Una prueba unitaria (`apps/site/src/lib/headers.spec.ts`) parsea ambos archivos y falla si difieren en CSP, HSTS, Permissions-Policy o cualquier otro header de seguridad, y verifica que existan las reglas noindex de `pages.dev` y las reglas de caché inmutable.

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