# F38 · Esqueletos de carga, animación deportiva y botón "Instalar app" (`apps/web`)

**Alcance (decisión 74, módulos M1–M3):** solo web y `brand.ts` (campo opcional `sport`). Sin API, base de datos, correos ni dependencias nuevas.

**M1 · Esqueletos (`components/loading/skeleton.tsx`, `skeletons.tsx`)**
- `ListSkeleton` (listas: alumnos, apoderados, asistencias, auditoría, correos, grupos, cuotas, pagos, usuarios, clases canceladas, historial de importaciones, notificaciones, toma de lista), `CardGridSkeleton` (locales, planes), `DashboardSkeleton` (panel F34), `RecordSkeleton` (fichas, recibo, Mi plan, ficha del portal), `QrSkeleton` (QR del portal) y `PageSkeleton` (`loading.tsx` de `(admin)/admin` y `(portal)/portal`, dentro del shell).
- Cada uno es UN `role="status"` con `aria-busy="true"` cuyo texto es el mensaje que antes llevaba el spinner (mismos textos para lectores de pantalla y pruebas); los bloques van `aria-hidden`. Mismo contorno que el contenido real (CLS ≈ 0).
- Aparecen solo si la carga pasa de 150 ms (`.alq-loading-in`, animación con retraso; el espacio se reserva desde el primer cuadro). El brillo se apaga con "reducir movimiento".
- Siguen con spinner: botones, diálogos, la cámara del escáner, `restablecer-contrasena` y las páginas legales públicas.

**M2 · Animación deportiva (`components/loading/sport-loader.tsx`, `sport-balls.tsx`, `lib/loading/sport-order.ts`)**
- Pantalla completa de `AuthGate` ("Cargando tu sesión"), `/` y `/inicio` ("Abriendo la aplicación"): un balón que rebota y cambia de deporte cada 2 rebotes (fútbol, vóley, básquet, tenis) sobre el wordmark de la academia. Dibujos propios en SVG con tokens semánticos (claro/oscuro).
- **CSS puro** (`components/loading/loading.css`, importado en el layout raíz), no GSAP: se mueve desde el HTML del servidor, antes de hidratar, y no agrega JS. Fuera de `globals.css` a propósito (las ramas `academia/*` editan ese archivo).
- Nunca espera: la pantalla reemplaza la animación apenas llegan los datos (el escáner abre al instante). Con "reducir movimiento" queda quieto el balón del deporte principal.
- `BRAND.sport` (opcional en `BRAND_CONFIG`, por defecto `football`; `BRAND_SPORTS` en `@alq/shared`) decide el primer balón. El cambio de balón asume 4 deportes: si se agrega uno, cambiar `* 4` y el 25 % de `alq-swap` en `loading.css` (lo comprueba `loading-css.spec.ts`).

**M3 · "Instalar app" (`lib/pwa/install.ts`, `components/pwa/install-app-card.tsx`, `install-help-dialog.tsx`)**
- `Providers` llama `startInstallCapture()`: guarda `beforeinstallprompt` (con `preventDefault`, sin la mini barra de Chrome) y escucha `appinstalled`. `useInstallApp()` (`useSyncExternalStore`, en el servidor siempre `unavailable`) da el modo: `prompt` (Chrome/Edge/Android), `ios-safari` (guía Compartir → Agregar a inicio), `ios-other` (pide abrir Safari), `installed` (standalone o recién instalada) o `unavailable`.
- Dónde: tarjeta bajo el formulario de `/ingresar`, tarjeta en el inicio del portal con "Ahora no" (30 días en `localStorage`, con `try/catch`) y "Instalar app" en el menú de usuario (admin y portal). Oculto si ya está instalada o el navegador no puede instalar.
- El evento del navegador se usa una sola vez: tras el diálogo la tarjeta se va hasta que el navegador vuelva a ofrecerlo.

**Pruebas:** `loading.spec.tsx`, `loading-css.spec.ts`, `lib/pwa/install.spec.ts`, `install-app-card.spec.tsx`, `user-menu.spec.tsx` (ítem del menú), `packages/shared/src/brand.spec.ts`; e2e `pwa.spec.ts` "botón Instalar app" (evento simulado; Chromium sin cabeza nunca lo dispara).

**Gotchas:** Chromium solo dispara `beforeinstallprompt` en producción con el service worker y tras cierta interacción; en `pnpm dev` no hay botón (salvo en iPhone). Una academia con otro deporte agrega `sport: 'volleyball'` en su `brand.ts` (rama `academia/*`).
