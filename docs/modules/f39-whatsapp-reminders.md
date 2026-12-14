# F39 · Recordar por WhatsApp en la web (`apps/web`, `apps/e2e`)

**Alcance (decisión 75, módulo M4 fase 1):** pantallas sobre la API B37. Sin dependencias nuevas.

**"Recordar por WhatsApp" (`components/billing/whatsapp-reminder-button.tsx`)**
- En la ficha del alumno (junto a "Enviar aviso de deuda", solo con deuda vencida) y en cada fila de "Deudores". Los tres administradores (`billing.remind`).
- Diálogo: "Para" (selector si hay más de un apoderado que recibe avisos; número enmascarado), el **mensaje que escribió la API** (`data-testid="whatsapp-message"`, con sus saltos de línea), lo vencido por cuota con su contador y la nota "presiona Enviar en WhatsApp".
- "Abrir WhatsApp" es un enlace real (`<a href="https://wa.me/…" target="_blank" rel="noopener noreferrer">`): el navegador lo abre con el mismo clic (sin bloqueo de ventanas emergentes) y a la vez se registra `POST /students/:id/whatsapp-reminder` con el `clientRef` UUID v7 creado al abrir el diálogo (un reintento no cuenta dos veces). Sin número válido el botón queda desactivado con el motivo.
- Aviso final: "Se abrió WhatsApp con el recordatorio de …": nunca "enviado" (lo envía WhatsApp).

**"Deudores" (`/admin/pagos?ver=debtors`, `debtors-panel.tsx`)**: tercera vista de "Cuotas y pagos" (`GET /debtors`, clave bajo `billing` para que cualquier cobro la refresque): total vencido, una fila por alumno (enlace a la ficha, cuotas vencidas desde la más antigua, apoderado, "Recordado N veces por WhatsApp, el último …"), paginación y "Plantilla de WhatsApp".

**"Plantilla de WhatsApp" (`whatsapp-template-dialog.tsx`)**: el SYSTEM_ADMIN edita el mensaje (botones para insertar cada dato en el cursor, "Volver al mensaje sugerido") y los medios de pago; validación en español (`whatsappTemplateFormSchema`); los demás administradores la ven en solo lectura.

**Contador por cuota**: `ChargeRow` muestra "WhatsApp ×N" (lectores de pantalla: "Recordado N veces por WhatsApp").

**Otros**: texto de `GUARDIAN_WITHOUT_WHATSAPP`, etiqueta de auditoría "Recordatorio por WhatsApp" y entidad "Plantilla de WhatsApp"; la guía de "Cuotas y pagos" nombra «Deudores» (misma versión).

**Pruebas**: `lib/billing/whatsapp.spec.ts`, `components/billing/whatsapp-reminders.spec.tsx`; e2e `f39.spec.ts` (responde `https://wa.me/*` sin salir a Internet y compara el texto abierto con el del diálogo).
