import type { LegalTemplate } from './types.js';

/**
 * Documento 1 of "Documentos legales — Plataforma de asistencia QR (Gafda E.I.R.L.)" (draft of
 * 22-nov-2026, pending the lawyer's review). Every bracket of the draft is a variable here.
 */
export const TERMS_TEMPLATE: LegalTemplate = {
  id: 'terms',
  title: 'Términos y Condiciones del Servicio',
  version: '1.0',
  effectiveFrom: '2026-11-22',
  changes: ['Primera versión.'],
  required: true,
  body: `# Términos y Condiciones del Servicio

Versión {{doc.version}} · Vigente desde {{doc.effectiveFrom}}

Estos Términos regulan el uso de la plataforma de gestión y asistencia con QR (la **Plataforma**) que presta **{{provider.legalName}}**, con RUC {{provider.ruc}} y domicilio en {{provider.address}} (**Gafda**), a la academia deportiva que la contrata (la **Academia**). La Academia los acepta al activar su cuenta o su licencia.

## 1. El servicio

1.1. Gafda da a la Academia acceso, por internet, a la Plataforma para registrar alumnos, apoderados, horarios, asistencia con código QR, cuotas y pagos, notificaciones y reportes.

1.2. Gafda aloja la Plataforma en servidores de terceros, se encarga de su mantenimiento, copias de seguridad y actualizaciones, y asume los costos de servidores, dominio y envío de correos incluidos en el plan.

1.3. Cada Academia tiene su propia instalación y base de datos. La Plataforma se presenta con el nombre, logo y colores de la Academia en un subdominio de Gafda o en un dominio propio de la Academia, si así se acuerda.

1.4. La Plataforma se presta "tal como está". Gafda puede mejorarla o cambiar funciones sin reducir de forma sustancial lo que el plan incluye.

## 2. Planes, prueba y límites

| Plan | Alumnos | Precio mensual |
| --- | --- | --- |
| {{plan.basic.name}} | {{plan.basic.students}} | {{plan.basic.price}} |
| {{plan.standard.name}} | {{plan.standard.students}} | {{plan.standard.price}} |
| {{plan.multisite.name}} | {{plan.multisite.students}} | {{plan.multisite.price}} |

2.1. El pago anual equivale a {{plan.annualMonths}} mensualidades. Los precios {{terms.pricesIgv}}.

2.2. Cuentan para el límite los alumnos registrados que no estén eliminados ni retirados. Desde el {{plan.nearLimitPercent}} % del límite la Plataforma avisa y ofrece mejorar el plan; al 100 % no permite registrar, restaurar, reactivar ni importar más alumnos hasta mejorar el plan o retirar alumnos.

2.3. Gafda puede ofrecer una prueba gratuita de {{plan.trialDays}} días. Al terminar sin contratar un plan, se aplica la cláusula 4.

2.4. Gafda puede cambiar los precios avisando con 30 días de anticipación. El cambio rige desde el siguiente periodo de pago; los periodos ya pagados no cambian.

## 3. Pago

3.1. La suscripción se paga por adelantado, mensual o anualmente, por los medios que Gafda indique. Gafda emite el comprobante de pago electrónico que corresponda.

3.2. Cada pago se activa con una licencia digital que Gafda envía a la Academia o instala directamente. La licencia indica el plan, el límite de alumnos y la fecha hasta la que el servicio está pagado.

3.3. Lo pagado no es reembolsable, salvo que Gafda no preste el servicio por causa propia durante más de {{terms.refundOutageDays}} días seguidos; en ese caso devuelve la parte proporcional.

## 4. Falta de pago y suspensión

4.1. Si la fecha pagada vence sin renovación, la Academia tiene **{{plan.graceDays}} días calendario de gracia** con acceso normal y avisos en la Plataforma.

4.2. Vencida la gracia, Gafda **suspende el acceso del personal** de la Academia, que solo podrá ver la pantalla de su plan para renovarlo. El portal de padres, apoderados y alumnos sigue mostrando el código QR y el horario.

4.3. La suspensión no borra datos. El acceso se restablece al registrarse el pago, sin costo adicional.

4.4. Si la suspensión dura más de {{terms.suspensionTerminationDays}} días, Gafda puede dar por terminado el contrato conforme a la cláusula 9.

## 5. Obligaciones de la Academia

5.1. Usar la Plataforma solo para gestionar su academia y conforme a la ley.

5.2. Obtener y conservar el consentimiento de los padres o tutores para tratar los datos de los alumnos menores de edad, y de los demás titulares cuando corresponda, así como informarles mediante su política de privacidad.

5.3. Cuidar las contraseñas de su personal, dar de baja a quien ya no trabaje con ella y avisar a Gafda de inmediato si sospecha de un uso no autorizado.

5.4. No intentar copiar, desarmar, revender ni dar acceso a la Plataforma a terceros ajenos a la Academia.

5.5. Revisar la exactitud de los datos que registra, incluidos montos cobrados y asistencias.

## 6. Datos personales

6.1. La Academia es la titular del banco de datos y la responsable del tratamiento. Gafda actúa como encargada del tratamiento y solo trata los datos para prestar el servicio, conforme al **Contrato de Encargo de Tratamiento** (Documento 2), que forma parte de estos Términos.

6.2. Los datos son de la Academia. Gafda no los vende, no los cede ni los usa para publicidad.

## 7. Propiedad intelectual

7.1. La Plataforma, su código, diseño y documentación son de Gafda. La suscripción da a la Academia un derecho de uso no exclusivo e intransferible mientras esté vigente.

7.2. El nombre, logo y colores de la Academia siguen siendo suyos; la Academia autoriza a Gafda a usarlos solo para mostrarlos dentro de su instalación.

## 8. Disponibilidad, soporte y responsabilidad

8.1. Gafda procura que la Plataforma esté disponible de forma continua, salvo mantenimientos avisados y fallas de terceros (proveedores de nube, internet, energía). La toma de asistencia funciona sin internet y se sincroniza al reconectarse.

8.2. Soporte: por WhatsApp al {{provider.whatsapp}} o por correo a {{provider.email}}, en horario {{provider.supportHours}}.

8.3. Gafda no responde por daños indirectos, lucro cesante ni pérdida de oportunidades. Su responsabilidad total queda limitada a lo pagado por la Academia en los 12 meses anteriores al hecho, salvo dolo o culpa inexcusable.

## 9. Duración y terminación

9.1. El contrato dura por periodos mensuales o anuales que se renuevan con cada pago.

9.2. La Academia puede dejar de renovar en cualquier momento. Gafda puede terminarlo si la Academia incumple estos Términos y no lo corrige en 15 días desde el aviso, o en el caso de la cláusula 4.4.

9.3. Al terminar, la Academia tiene **60 días** para pedir una copia de sus datos en formato de hoja de cálculo. Luego Gafda elimina la instalación, la base de datos, las fotos y las copias de seguridad, salvo lo que la ley obligue a conservar.

## 10. Cambios, comunicaciones y ley aplicable

10.1. Gafda puede actualizar estos Términos avisando con 30 días de anticipación en la Plataforma o por correo. Seguir usando el servicio después de esa fecha implica aceptar la nueva versión.

10.2. Las comunicaciones se hacen al correo registrado por la Academia y a {{provider.email}}.

10.3. Rigen las leyes del Perú. Las partes intentarán resolver cualquier controversia de buena fe y, si no lo logran, se someten a los jueces de {{provider.courtCity}}.
`,
};
