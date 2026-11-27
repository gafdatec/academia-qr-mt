# F31 · Panel de la marca en el ingreso (decisión 59)

- **Dónde:** `apps/web/src/app/(auth)/layout.tsx` (ingresar, olvidé, restablecer y cambiar contraseña) + `apps/web/src/components/brand/auth-showcase.tsx`. Sin cambios de API, base de datos ni dependencias.
- **Qué cambia:** fuera las franjas (`bg-stripes`, estilo del club original). Panel con el degradado de la marca (`brand-700` → `brand-950`), puntos tenues y un brillo `brand-500`; en celular, franja compacta con el `Wordmark`; desde `lg` (1024 px), el panel con siete tarjetas flotantes.
- **Tarjetas** (`data-float`, dentro de capas `data-depth` para el paralaje): foto de la entrada, "Asistencia de hoy 86 %", llegada registrada, "Correo enviado", cuota vencida, fotos de natación y karate. Personas inventadas (las mismas del sitio). Colores solo con tokens (`bg-surface`, `bg-warning-soft`, `bg-success-solid`…).
- **Fotos:** copias de `apps/site/public/fotos` en `apps/web/public/login/` (WebP, < 60 KB cada una), `loading="lazy"` y `alt=""`: el panel está oculto en celular, así que no se descargan.
- **GSAP** solo por `lib/onboarding/gsap.ts`, dentro de `useGSAP` con `scope` y `gsap.matchMedia(SHOWCASE_MOTION)` = `(min-width: 1024px) and (prefers-reduced-motion: no-preference)`: entrada escalonada (`fromTo`, ~0,9 s), flotación por tarjeta (`yoyo`, ritmos distintos, rotación relativa para conservar la inclinación), paralaje con `quickTo` (nunca con dedo), pausa con `visibilitychange`. Con "reducir movimiento" no se crea ninguna animación y las tarjetas se ven quietas.
- **Antes de la animación** las tarjetas llevan `motion-safe:lg:invisible` (sin parpadeo); GSAP las muestra con `autoAlpha`.
- **Marca blanca:** nada de precios, prueba gratis ni venta. Crédito "Con la tecnología de Acadexy" (`PRODUCT`) salvo cuando la marca es la propia Acadexy (demo).
- **Accesibilidad:** todo el panel es `aria-hidden` (decorativo); el formulario no cambia (mismas etiquetas y selectores).
- **Pruebas:** `auth-showcase.spec.tsx` (marca, sin "Alianza" ni precios, 7 tarjetas, fotos diferidas, animación solo dentro del `matchMedia`, pausa), `auth-layout.spec.tsx` (panel decorativo sin franjas) y e2e `auth.spec.ts` (tarjetas visibles a 1280 px, ocultas a 390 px).
- **Gotcha:** `bg-stripes` sigue en `globals.css` sin uso a propósito: las ramas `academia/*` cambian ese archivo y no conviene tocarlo sin necesidad.
