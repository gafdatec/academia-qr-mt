# F33 · Avisos del apagado de la prueba (decisión 63)

- **Por qué:** desde B29 una prueba no pagada se apaga el día de su suspensión, así que después nadie ve "Mi plan" ni la pantalla de suspensión. Las fechas se avisan **antes**, durante la prueba.
- **"Mi plan"** (`plan-status-card.tsx`, `data-testid="trial-timeline"`): `trialTimelineText(status)` = "Si no activas una licencia: el <apagado> el sistema se apaga (ni el personal ni las familias podrán ingresar) y el <borrado> se borran todos los datos." Fechas de `@alq/shared` (`unpaidTrialPowerOffDate`, `unpaidTrialDeletionDate`); sin licencia ni en prueba → `TRIAL_END_TEXT` (texto general, también actualizado).
- **Aviso del panel** (`subscriptionNotice`, solo admin del sistema, como antes): en los últimos `TRIAL_WARNING_DAYS` (3) días pasa a tono `warning` y agrega "Ese día el sistema se apaga y nadie podrá ingresar, tampoco las familias." Antes sigue en `info` con el texto de F22.
- **Pantalla de suspensión** (`SuspendedNotice`) de una prueba no pagada: ya no dice que el portal de las familias sigue funcionando; dice que hoy se apaga el sistema, que los datos se guardan hasta la fecha de borrado y que vuelve con todo si se contrata. La de un plan pagado vencido no cambia.
- **Sitio:** la respuesta "¿Qué pasa cuando termina la prueba?" dice que al día siguiente se apaga y que, si contrata en los 15 días, se vuelve a encender.
- **Correos:** no hay correo de fin de prueba (solo los avisos del 90 % y 100 % del tope), así que no cambia ninguna plantilla.
- **Sin cambios** de API, base de datos ni dependencias. Pruebas: `subscription.spec.ts`, `my-plan-screen.spec.tsx`, `subscription-gate.spec.tsx`, `site.spec.ts`.
