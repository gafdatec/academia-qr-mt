# B38 · Base multitenant (`packages/database`, `apps/api`) — repo `academia-qr-mt`

**Alcance (ADR-0001):** la base pasa a tener academias (inquilinos). Sin cambios de comportamiento en una instalación dedicada (una sola academia). Contexto por petición, RLS con políticas y resolución por subdominio llegan en B39–B40.

**Migración `20261216000000_b38_multitenant_base`**
- `academies` (`AcademyStatus`, slug = subdominio con CHECKs y reservados, marca, `addons` jsonb, RLS). Crea la academia de la instalación (nombre del perfil legal o "Academia", slug provisional `academia`) y le asigna todas las filas existentes (DEFAULT constante, sin UPDATE).
- `academy_id uuid NOT NULL DEFAULT alq_current_academy()` + FK `RESTRICT` + índice inicial en las 35 tablas de academia. Globales: `academies`, `plan_catalog_state`.
- `alq_current_academy()`: `app.academy_id` de la transacción o la única academia; con 2+ y sin ajuste → 42501.
- Únicos por academia: usuario, correo, código de local, documento de alumno y apoderado, recibo, `client_ref` de asistencias y pagos, `dedupe_key`, `idempotency_key`, `sha256` de importaciones. Globales a propósito: hashes de tokens y `license_id`.
- `subscription_state`, `academy_profile`, `whatsapp_settings`: PK `academy_id` (adiós `id = 1`); trigger `academies_create_rows` crea su `subscription_state` y su `whatsapp_settings` al insertar una academia. `legal_publications`: PK `(academy_id, document_id, version)`.
- Trigger `alq_tenant_guard` en cada tabla de academia: `academy_id` inmutable (23514) y referencias de la misma academia (23503), `SECURITY DEFINER`.

**Código:** `currentAcademyId(db)` en `@alq/database` (B39 lo reemplaza por el contexto) donde había `id = 1`; búsquedas por `clientRef`, `sha256`, `username`, `code` con `findFirst`. La auditoría de perfil y WhatsApp usa el id de la academia como `entityId`. `demo:reset` copia la fila de la academia (mismo id).

**Pruebas:** `tenant-schema.int.spec.ts` = guardia de esquema (toda tabla de academia: columna, FK, índice, RLS, trigger con todas sus referencias, sin únicos naturales globales) + reglas con dos academias (sin ajuste falla, únicos por academia, referencia cruzada rechazada, academia con filas no se borra). b17/b37 checks adaptados.

**Gotchas:** una tabla nueva (aquí o tras `merge upstream/main`) rompe la guardia hasta adaptarla con una migración en este repo. Hasta B39 un pool NO es seguro: nada se despliega hasta B42.
