# B42 · Salida del multitenant — repo `academia-qr-mt`

**Alcance (ADR-0001 §6, fase 9).** Lo que faltaba para publicar un pool. Sin migraciones nuevas. Una instalación dedicada no cambia. Guías: `docs/deploy/pool.md` y `docs/deploy/mover-a-pool.md`.

## Código
- **Academia interna (`reservePoolAcademy`, `deploy-db.mjs`):** la migración B38 siempre crea una academia (`academia`). En un pool nuevo respondía en `academia.<dominio>` y, con una sola academia, `alq_current_academy()` la adivinaba. Ahora el pre-deploy la cierra como `pool-interno` (DELETING). Se queda: un pool nunca tiene una sola academia, así que una consulta sin contexto falla con 42501. El Panel no la ve. Con `TENANCY_MODE=pool`, `SEED_ADMIN_*` detiene el despliegue.
- **Correos por plan (`email-quota.ts`, solo pool):** cuenta los enviados del mes de Lima. Al agotarse, lo pendiente pasa a CANCELLED `QUOTA_EXCEEDED`, salvo `EMAIL_QUOTA_EXEMPT`. Se revisa una vez por lote: puede pasarse en menos de 50. Avisos internos al 80 % y 100 % (`SubscriptionNotices`) y "De N de tu plan" en `/admin/correos`. **Cambiar una cantidad cambia los Términos 2.5** y pide aceptarlos otra vez.
- **Archivo cifrado (`academy-transfer/cipher.ts`):** AES-256-GCM con `ACADEMY_FILE_KEY`; `academy.mjs keygen` la crea. `export` sin clave se niega (`--plain` a propósito). Los archivos sin cifrar y las copias del Panel se siguen leyendo.
- **`rehearse-move.mjs`:** ensayo completo de un traslado con datos reales en una base desechable (solo `localhost`).
- **`ops.sh photos-copy` / `photos-purge`:** fotos y logo de una academia entre buckets. Un error al listar nunca se toma por "no hay fotos".
- **`check-pool.mjs vars|verify`:** comprobador de solo lectura; exige Términos ≥ 1.2. `pool-smoke.mjs` (28) prueba las mismas respuestas.
- **Dependencias:** `glob`, `minimatch` y `semver` de `@serwist/*` fijados a versiones corregidas; `pnpm audit --prod` limpio.

## Textos (aprobados por el abogado el 17-dic-2026)
- **Legales 1.2** (`legal/v1-2.ts`, vigentes desde el 2026-12-17): sistema compartido, correos por plan, prueba no contratada en el pool, activación sin licencia, copia cifrada de 60 días y Google como su custodio. Sin los 30 días de aviso porque no había clientes. La 1.1 se adelantó al 2026-12-16 (las fechas van en orden y nadie la había aceptado); los textos aprobados están fijados en `legal.spec.ts` (`APPROVED_BODIES`). `amendLegal` (`legal/amend.ts`) arma una versión con reemplazos exactos; los hashes de la 1.0 no cambian.
- **Aviso del registro `registro-1.1`:** guardado de 24 h y Railway. El contrato del Panel 1.7.0 acepta 1.0 y 1.1: **actualizar el Panel antes** de publicar este sitio, o los registros nuevos no se pueden importar.
- **Preguntas frecuentes del sitio:** ciertas para pool y dedicada.

## Riesgo que se acepta
`alq_provision_*` y `alq_trial_signup_*` sirven para cualquier academia: una inyección SQL en la API alcanzaría a todas. `queryRawUnsafe` está prohibido (`verify`) y los `Prisma.raw` solo llevan nombres de columna escritos en el código; se revisaron todos en esta tarea.

## Queda fuera
**Railway se crea al terminar el roadmap** (decisión del usuario, 17-dic-2026: su prueba dura 30 días); hasta entonces todo corre en local. Por eso quedan fuera: crear el proyecto en Railway, el DNS y las variables de Pages (guías; los hace el usuario), y la copia de fotos dentro de la copia del Panel.
