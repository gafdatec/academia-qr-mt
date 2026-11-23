import type { LegalTemplate } from './types.js';

/**
 * Documento 2 of "Documentos legales — Plataforma de asistencia QR (Gafda E.I.R.L.)".
 * The party clause changes with the customer type (decision 38); the signature table of the
 * draft is replaced by the electronic acceptance record (point to confirm with the lawyer).
 */
export const DPA_TEMPLATE: LegalTemplate = {
  id: 'dpa',
  title: 'Contrato de Encargo de Tratamiento de Datos Personales',
  version: '1.0',
  effectiveFrom: '2026-11-22',
  changes: ['Primera versión.'],
  required: true,
  body: `# Contrato de Encargo de Tratamiento de Datos Personales

Versión {{doc.version}} · Vigente desde {{doc.effectiveFrom}}

Celebran este contrato, de una parte, {{#if company}}**{{academy.legalName}}**, con RUC N.º {{academy.documentNumber}}, representada por {{academy.representativeName}}, identificado con {{academy.representativeDocument}},{{else}}**{{academy.legalName}}**, persona natural identificada con {{academy.document}},{{/if}} con domicilio en {{academy.address}}, titular del banco de datos y responsable del tratamiento (la **Academia**); y, de otra, **{{provider.legalName}}**, con RUC {{provider.ruc}} y domicilio en {{provider.address}}, encargada del tratamiento (**Gafda**). Se rige por la Ley N.º 29733 y su Reglamento (D.S. N.º 016-2024-JUS) y forma parte de los Términos y Condiciones del Servicio.

## 1. Objeto

Gafda tratará datos personales por cuenta de la Academia solo para prestarle la Plataforma: alojarlos, guardarlos, respaldarlos, mostrarlos a sus usuarios autorizados y enviar las notificaciones que la Academia active.

## 2. Datos y titulares

| Titulares | Datos |
| --- | --- |
| Alumnos (incluye menores de edad) | Nombres, tipo y número de documento, fecha de nacimiento, foto (si se autoriza), grupo, horario, asistencias, cuotas y pagos, entrega de uniforme |
| Padres, madres y apoderados | Nombres, documento, celular, correo, dirección, parentesco, autorizaciones de datos e imagen |
| Personal de la Academia | Nombres, correo, rol, local asignado, registros de acceso y de acciones (auditoría) |

La Plataforma no está diseñada para guardar datos sensibles (por ejemplo, de salud). La Academia no debe registrarlos en campos de texto libre.

## 3. Obligaciones de Gafda

3.1. Tratar los datos solo según las instrucciones de la Academia, que son las de estos documentos y las acciones que su personal realiza en la Plataforma. No usarlos para fines propios, publicidad ni perfiles.

3.2. Guardar confidencialidad y exigirla a su personal, incluso después de terminado el contrato.

3.3. Aplicar medidas de seguridad técnicas y organizativas, entre ellas: conexión cifrada (HTTPS); contraseñas guardadas con cifrado irreversible; acceso por roles limitado al local de cada usuario; fotos en almacenamiento privado con enlaces temporales; registro de auditoría de cambios; número de documento enmascarado en registros técnicos; copias de seguridad diarias con 30 días de retención.

3.4. Ayudar a la Academia a atender las solicitudes de acceso, rectificación, cancelación, oposición y portabilidad de los titulares, dentro de los plazos legales.

3.5. Comunicar a la Academia cualquier incidente de seguridad que afecte los datos **sin demora indebida y a más tardar dentro de las 24 horas** de detectarlo, con la información disponible, para que la Academia pueda notificar a la Autoridad Nacional de Protección de Datos Personales y a los titulares en el plazo de 48 horas que exige el Reglamento. Gafda documentará el incidente y las medidas tomadas.

3.6. Permitir que la Academia verifique el cumplimiento de este contrato, mediante la información y documentación razonable que solicite.

## 4. Subencargados y transferencia internacional

4.1. La Academia autoriza a Gafda a usar estos proveedores, que tratan los datos solo para el servicio:

| Proveedor | Servicio | Ubicación |
| --- | --- | --- |
| Railway Corporation | Servidores, base de datos, almacenamiento de fotos y copias de seguridad | {{terms.railwayLocation}} |
| Mailtrap (Railsware) | Envío de correos transaccionales | {{terms.mailtrapLocation}} |

4.2. Este uso implica una transferencia internacional de datos. Gafda elegirá proveedores con niveles adecuados de protección y les exigirá obligaciones equivalentes a las de este contrato.

4.3. Gafda avisará a la Academia con 30 días de anticipación antes de agregar o cambiar un subencargado. La Academia podrá oponerse por motivos razonables y, si no hay acuerdo, terminar el contrato sin penalidad.

## 5. Obligaciones de la Academia

5.1. Contar con base legal para el tratamiento, en especial el consentimiento de padres o tutores para los alumnos menores de 14 años, e informar a los titulares mediante su política de privacidad (Documento 3 sirve como modelo).

5.2. Cumplir sus propias obligaciones como titular del banco de datos, incluida su inscripción en el Registro Nacional de Protección de Datos Personales cuando corresponda.

5.3. Dar acceso a la Plataforma solo a su personal autorizado.

## 6. Fin del encargo

Al terminar el servicio, Gafda entregará a la Academia, si lo pide dentro de 60 días, una copia de sus datos en formato de hoja de cálculo, y luego los eliminará de la base de datos, el almacenamiento de fotos y las copias de seguridad (estas últimas, al cumplirse su ciclo de 30 días), salvo obligación legal de conservarlos.

## 7. Aceptación

La Academia acepta este contrato electrónicamente desde la Plataforma. El registro de la aceptación (usuario, fecha y hora, versión y huella SHA-256 de este texto) hace las veces de firma de ambas partes.
`,
};
