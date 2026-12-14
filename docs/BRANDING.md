# Marca blanca: cómo personalizar el sistema para una academia

El sistema no tiene marca propia. Cada academia que lo compra recibe **su propia instalación**
(base de datos, bucket de fotos y claves QR separadas) y su identidad se configura en **un solo
archivo**: `packages/shared/src/brand.ts`.

> **F28:** el repositorio base trae como marca demo la de **Acadexy** (el producto de GafdaTec: logo en `apps/web/public/brand/logo.png`, color `#0066fd`). Es la que se ve en `demo.acadexy.app`. En la copia de cada academia se reemplaza por la suya con los pasos de abajo.

## 1. Cambiar nombre, iniciales, color y logo

Edita `BRAND_CONFIG` en `packages/shared/src/brand.ts`:

| Campo | Para qué sirve | Ejemplo |
| --- | --- | --- |
| `name` | Nombre completo: títulos, recibos, correos, remitente por defecto (si `MAIL_FROM` no trae nombre) | `Academia Deportiva Los Andes` |
| `shortName` | Nombre corto: menú lateral, login, app instalada | `Los Andes` |
| `subtitle` | Segunda línea bajo el nombre (puede ir vacía `''`) | `Escuela de fútbol` |
| `initials` | 1 a 3 letras: ícono de la app, favicon, menú contraído | `LA` |
| `primaryColor` | Color de la academia en hex | `#c8102e` |
| `logo` | `null` = nombre en texto; o el logo (ver abajo) | `{ src: '/brand/logo.svg', alt: 'Los Andes' }` |
| `defaultProvince` | Provincia que se propone al crear un local | `Arequipa` |
| `sport` (opcional, F38) | Deporte principal: su balón abre la animación de carga (`football`, `volleyball`, `basketball`, `tennis`; si falta, `football`) | `'volleyball'` |

Después: `pnpm build` (o reinicia `pnpm dev`).

**Colores.** Con un solo color se generan todos los de la interfaz (tema claro y oscuro, menú,
botones, enlaces, ícono, pantallas de inicio y correos) en `brand-palette.ts`. El tono sale del
color de la academia y la luminosidad es fija, así que **cualquier color** queda legible (WCAG AA):
lo comprueba `apps/web/src/lib/theme/brand-palette.spec.ts` en toda la rueda de colores. Si el
color del cliente es muy claro (amarillo, celeste), el sistema usa una versión más oscura del
mismo tono para botones y menú: es lo esperado.

**Logo.** Copia el archivo a `apps/web/public/brand/` (de preferencia SVG o PNG con fondo
transparente) y ponlo en `logo`. Reemplaza al nombre en el menú, el login y los recibos. El ícono
de la app y el favicon siguen usando las iniciales sobre el color (se generan al compilar).
Usa solo logos que la academia te entregue y te autorice a usar.

**Valores por defecto.** `apps/web/src/app/globals.css` guarda la paleta de la marca demo; al
correr la app, el layout inyecta la paleta de la marca configurada. Si cambias `primaryColor` en
el repositorio base o en la rama de una academia, regenera esos valores con
`pnpm --filter @alq/shared build && node scripts/brand/sync-brand-css.mjs` (B26) para que el
test que los compara siga en verde (`--check` solo comprueba).

## 2. Nueva academia (instalación propia)

1. Crea su rama `academia/<INSTANCE_ID>` desde `main`, edita `brand.ts`, copia el logo y corre
   `node scripts/brand/sync-brand-css.mjs` (B26; pasos completos en `docs/deploy/primera-instalacion.md` §3).
   Nunca se fusiona en `main`; para actualizarla se fusiona `main` en ella. Lo cuida la guardia de
   ramas (B27): el hook `pre-push` y el job `branch-guard` del CI rechazan una rama de academia que
   cambie algo fuera de `brand.ts`, `apps/web/public/brand/` y `globals.css`.
2. Genera claves **nuevas** para ella. Nunca reutilices las de otra academia: un QR de una
   academia sería válido en la otra.
   - `QR_SIGNING_PRIVATE_KEY`: `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`
   - La clave pública no se configura: el escáner la pide a `GET /api/v1/qr/public-key` (sesión iniciada).
   - `JWT_ACCESS_SECRET`, `CRON_SECRET`, `APP_DB_PASSWORD`: los genera Railway en cada proyecto (`${{ secret(…) }}`).
3. Base de datos, Redis y bucket propios. Correo (B21, decisión 45): la misma cuenta de Resend (B25; antes Mailtrap) y el mismo subdominio de envío de Gafda E.I.R.L. (`notificaciones.acadexy.app`) para todas; `MAIL_FROM` = `Nombre de la academia <INSTANCE_ID@notificaciones…>` y `MAIL_REPLY_TO` = su correo real (ver `docs/deploy/railway.md` §3 y §5). Sin DNS nuevos.
4. Datos iniciales: `SEED_DEMO=false` y un `SEED_ADMIN_*` real (ver `packages/database/.env.example`).
   Los alumnos y apoderados se cargan con la plantilla Excel (Carga masiva).

## 3. Demo local para mostrar a una academia

```bash
pnpm db:up            # Postgres + Redis en Docker
pnpm --filter @alq/database db:deploy
pnpm --filter @alq/database db:seed     # SEED_DEMO=true: 2 sedes, grupos, alumnos y pagos ficticios
pnpm dev              # http://localhost:3000
```

Entra con `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` (administrador) o con los usuarios demo
(`admin.sanborja@example.com`, `admin.miraflores@example.com`, apoderados `*@example.com`) y la
clave `SEED_DEMO_PASSWORD`. Para mostrarle al prospecto *su* marca: cambia `brand.ts` con su
nombre, iniciales y color, y reinicia `pnpm dev`.

## Qué NO cambia por academia

- Moneda (PEN) y zona horaria (`America/Lima`): `packages/shared/src/constants.ts`.
- El prefijo interno del QR (`ALQR1`) es un identificador de formato, no una marca: no se ve en
  pantalla y cambiarlo invalida los QR ya emitidos.
- El scope de los paquetes (`@alq/*`) es interno.
