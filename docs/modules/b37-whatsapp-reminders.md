# B37 · Recordatorio de cobro por WhatsApp con `wa.me` (`packages/*`, `apps/api`)

**Alcance (decisión 75, módulo M4 fase 1, costo 0):** la API escribe el mensaje con la plantilla de la academia y las cifras reales; el celular del administrador abre WhatsApp con el texto ya escrito y él presiona Enviar. Sin API de Meta ni dependencias nuevas. Pantallas en F39. La fase 2 (WhatsApp Cloud API por paquetes) es un complemento de pago aparte (chat 20 del roadmap).

**Base de datos (migración `20261215000000_b37_whatsapp_reminders`)**
- `whatsapp_settings` (singleton id = 1, CHECK): `template` (null = la sugerida de `@alq/shared`, 20–1000 caracteres), `payment_methods` (texto de `{medios_pago}`), `updated_at`, `updated_by`. RLS. Un `demo:reset` la vacía: se lee como la sugerida y se crea al guardar (upsert).
- `charge_reminders`: una fila por cuota vencida cada vez que se abre un recordatorio (contador por cuota). `channel` (`ReminderChannel`: `WHATSAPP`; la fase 2 sumará su valor), `client_ref` UUID v7, único `(charge_id, client_ref)`, quién y a qué apoderado. Trigger: la cuota debe ser de ese alumno y local; solo inserción (UPDATE/DELETE → 42501, salvo las acciones de las FK). Solo ids: ni teléfono ni texto. RLS.
- `AuditAction` `WHATSAPP_REMINDER`; código de error `GUARDIAN_WITHOUT_WHATSAPP`.

**Endpoints (`modules/whatsapp-reminders`)**
- `GET /whatsapp-reminders/settings` (`billing.remind`) · `PUT /whatsapp-reminders/settings` (`academy.write` = SYSTEM_ADMIN; `WhatsappSettingsInputSchema`: solo los datos conocidos entre llaves, sin caracteres de control, respeta saltos de línea; auditado `UPDATE whatsapp_settings`; 30/15 min).
- `GET /debtors?page&pageSize` (`billing.remind`; local activo, los locales del SITE_ADMIN o todos): alumnos vivos con deuda vencida, mayor deuda primero, total y suma; apoderado por defecto, `hasWhatsapp` (nunca el número), contador y último recordatorio. 300/15 min.
- `GET /students/:id/whatsapp-reminder?guardianId` (`billing.remind`, alcance del personal): cuotas vencidas (más antigua primero, mismas reglas `charge_overdue_amount`/`charge_next_due` con gracia del local y pago a cuenta), apoderados que reciben avisos (principal primero, número enmascarado `+51 ••• ••• 321`), mensaje y enlace `https://wa.me/<número>?text=`; no escribe nada. 300/15 min.
- `POST /students/:id/whatsapp-reminder` `{ guardianId, clientRef }` (`billing.remind`: el GENERAL_ADMIN también, como el correo de deuda): recalcula las cuotas vencidas, inserta una fila por cuota (`skipDuplicates`) y audita `WHATSAPP_REMINDER` con ids y montos → `RECORDED` | `DUPLICATE`. 409 `NO_OVERDUE_DEBT` / `GUARDIAN_WITHOUT_WHATSAPP`; 404 si el apoderado no es del alumno o no recibe avisos. 120/15 min. Sin límite diario: el administrador decide cuándo escribir.
- `ChargeDto.reminderCount` (`_count` en `CHARGE_SELECT`); las familias siempre reciben 0.

**Número de WhatsApp (`whatsappPhone`)**: 9 dígitos que empiezan con 9 → `51…`; `+51`/`0051`/`51` + 9 dígitos con 9; otro país solo con `+` o `00`. Un fijo de Lima no sirve.

**Plantilla**: datos `{apoderado} {alumno} {monto} {vencimiento} {detalle} {academia} {local} {telefono_local} {medios_pago}`; `{academia}` es `BRAND.name`; `{detalle}` lista hasta 8 cuotas ("• y N cuotas más"); una línea que solo tenía datos vacíos se quita (sin medios de pago no aparece "Puede pagar por:").

**Pruebas**: `whatsapp-reminders.spec.ts` (shared), `whatsapp-message.spec.ts` (api), `b37-checks.int.spec.ts` (BD), `b37-whatsapp-reminders.e2e-spec.ts` (api: vista previa, conteo una vez por `clientRef`, auditoría sin teléfono, roles y alcance, errores, plantilla, deudores paginados).

**Gotchas**: el sistema solo sabe que se abrió WhatsApp, no si se envió (los textos nunca dicen "enviado"). La plantilla es una por academia: al pasar a multiacademia se vuelve un singleton por `academy_id`.
