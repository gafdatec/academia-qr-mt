import type { LegalTemplate } from './types.js';

/**
 * Documento 3 of "Documentos legales — Plataforma de asistencia QR (Gafda E.I.R.L.)": the
 * privacy policy the academy publishes for families (`/legal/privacidad`, portal and login).
 */
export const PRIVACY_TEMPLATE: LegalTemplate = {
  id: 'privacy',
  title: 'Política de Privacidad',
  version: '1.0',
  effectiveFrom: '2026-11-22',
  changes: ['Primera versión.'],
  required: false,
  body: `# Política de Privacidad

Versión {{doc.version}} · Vigente desde {{doc.effectiveFrom}}

En **{{academy.brandName}}** cuidamos los datos de nuestros alumnos y sus familias. Aquí explicamos, en palabras simples, qué datos usamos, para qué y qué derechos tienen.

## 1. Quién es responsable

El responsable de sus datos es **{{academy.legalName}}**, {{#if company}}con RUC N.º {{academy.documentNumber}}{{else}}identificado con {{academy.document}}{{/if}}, y domicilio en {{academy.address}}. Contacto: {{academy.email}} · {{academy.phone}}.

Para el sistema de asistencia y pagos usamos la plataforma de **{{provider.legalName}}** (RUC {{provider.ruc}}), que guarda los datos por encargo nuestro y no puede usarlos para nada más.

## 2. Qué datos usamos

- **Del alumno:** nombres, documento, fecha de nacimiento, foto (solo con su autorización), grupo y horario, asistencias, cuotas y pagos.
- **Del padre, madre o apoderado:** nombres, documento, celular, correo, dirección y parentesco.

## 3. Para qué los usamos

- Matricular al alumno y organizar sus grupos y horarios.
- Registrar su asistencia con el código QR.
- Llevar el control de cuotas y pagos y emitir recibos.
- Avisarle por correo y en el portal sobre asistencias, cuotas y cambios de clase.
- Mostrarle a usted, en el portal, el QR, el horario y los pagos de su hijo o hija.

No vendemos sus datos ni los usamos para publicidad de terceros.

## 4. Niños, niñas y adolescentes

Para alumnos menores de 14 años, el tratamiento se basa en el consentimiento del padre, madre o tutor, que se registra al matricular. Los mayores de 14 años pueden dar su propio consentimiento para usar su cuenta de alumno.

## 5. Fotos

La foto del alumno solo se guarda si usted lo autoriza y sirve para identificarlo al tomar asistencia. Puede retirar la autorización desde "Mi perfil" en el portal; la foto se borra. También se borra si el alumno es dado de baja.

## 6. Con quién se comparten

Solo con los proveedores que hacen funcionar el sistema: {{provider.legalName}} y los servicios de servidores y correo que contrata, ubicados en Estados Unidos. Esto implica una transferencia internacional de datos, con las protecciones exigidas por la ley peruana. Fuera de ello, solo los compartimos si una autoridad lo exige legalmente.

## 7. Cuánto tiempo los guardamos

Mientras el alumno esté en la academia y luego por {{terms.retentionAfterLeaving}} para atender pagos pendientes, reclamos u obligaciones legales. Después se eliminan.

## 8. Cómo los protegemos

Acceso con contraseña y por roles, conexión cifrada, fotos en almacenamiento privado, copias de seguridad y registro de quién hace cada cambio.

## 9. Sus derechos

Usted puede pedir **acceder** a sus datos o los de su hijo, **corregirlos**, **eliminarlos**, **oponerse** a su uso o recibirlos en un formato digital. Escríbanos a {{academy.email}} con su nombre y documento; respondemos en los plazos que fija la ley. Si no queda conforme, puede acudir a la Autoridad Nacional de Protección de Datos Personales del Ministerio de Justicia y Derechos Humanos.

## 10. Cambios

Si cambiamos esta política, lo avisaremos en el portal antes de que rija la nueva versión.
`,
};
