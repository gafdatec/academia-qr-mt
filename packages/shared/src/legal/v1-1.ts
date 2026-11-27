import { DPA_TEMPLATE } from './dpa.js';
import { PRIVACY_TEMPLATE } from './privacy.js';
import { TERMS_TEMPLATE } from './terms.js';
import type { LegalTemplate } from './types.js';

/**
 * B25 (decisions 52, 53 and 55, user, 25-nov-2026) · version 1.1 of the three documents: the
 * free trial has the Básico limit (80 students), an unpaid trial is deleted 15 days after the
 * staff are suspended, the service is Acadexy (a product of Gafda E.I.R.L., acadexy.app) and the
 * emails go through Resend instead of Mailtrap. Draft for the lawyer's review, like 1.0. Each 1.1 body is the frozen 1.0
 * body with the exact replacements below, so the lawyer reads only what changed; a replacement
 * whose text is not found throws at import (and the unit tests fail).
 */
export const V1_1_EFFECTIVE_FROM = '2027-01-01';

function amend(base: LegalTemplate, changes: string[], edits: [string, string][]): LegalTemplate {
  let body = base.body;
  for (const [from, to] of edits) {
    const at = body.indexOf(from);
    if (at < 0 || body.indexOf(from, at + 1) >= 0) {
      throw new Error(`${base.id} 1.1: the text to replace must appear once: ${from.slice(0, 60)}`);
    }
    body = body.replace(from, to);
  }
  return { ...base, version: '1.1', effectiveFrom: V1_1_EFFECTIVE_FROM, changes, body };
}

export const TERMS_TEMPLATE_1_1 = amend(
  TERMS_TEMPLATE,
  [
    'La Plataforma se identifica como Acadexy, producto de Gafda E.I.R.L., en el dominio acadexy.app; contacto en contacto@acadexy.app (introducción, 1.3, 7.1 y 8.2).',
    'Prueba gratuita: hasta 80 alumnos, el límite del plan Básico, cualquiera sea el plan que la Academia piense contratar (cláusula 2.3).',
    'Prueba no contratada: al suspenderse, la Plataforma se apaga (sin acceso del personal ni de las familias) y la base se conserva; sin contratar un plan, la instalación y sus datos se eliminan 15 días después; antes se puede pedir una copia (nueva cláusula 4.5).',
    'Un plan contratado que vence sigue sin borrar datos por la suspensión (cláusulas 4.3 y 9.3).',
  ],
  [
    [
      'Estos Términos regulan el uso de la plataforma de gestión y asistencia con QR (la **Plataforma**) que presta',
      'Estos Términos regulan el uso de **{{provider.productName}}**, la plataforma de gestión y asistencia con QR (la **Plataforma**) que presta',
    ],
    [
      'en un subdominio de Gafda o en un dominio propio de la Academia',
      'en un subdominio de {{provider.website}} o en un dominio propio de la Academia',
    ],
    [
      '7.1. La Plataforma, su código, diseño y documentación son de Gafda.',
      '7.1. La Plataforma, la marca {{provider.productName}}, su código, diseño y documentación son de Gafda.',
    ],
    [
      '2.3. Gafda puede ofrecer una prueba gratuita de {{plan.trialDays}} días. Al terminar sin contratar un plan, se aplica la cláusula 4.',
      '2.3. Gafda puede ofrecer una prueba gratuita de {{plan.trialDays}} días con un máximo de {{plan.trialStudents}} alumnos, que es el límite del plan {{plan.basic.name}}, cualquiera sea el plan que la Academia piense contratar. Durante la prueba, la cláusula 2.2 se aplica con ese límite. Al terminar la prueba sin contratar un plan, se aplica la cláusula 4.5.',
    ],
    [
      '4.3. La suspensión no borra datos.',
      '4.3. Salvo lo dispuesto en la cláusula 4.5, la suspensión no borra datos.',
    ],
    [
      '4.4. Si la suspensión dura más de {{terms.suspensionTerminationDays}} días, Gafda puede dar por terminado el contrato conforme a la cláusula 9.\n',
      '4.4. Si la suspensión dura más de {{terms.suspensionTerminationDays}} días, Gafda puede dar por terminado el contrato conforme a la cláusula 9.\n\n4.5. **Prueba no contratada.** Si la prueba gratuita termina sin que la Academia contrate un plan, Gafda suspende el servicio ese mismo día: apaga la Plataforma de la Academia, de modo que ni el personal ni las familias pueden ingresar, y conserva la base de datos. Durante la prueba, la Plataforma informa la fecha de suspensión y la fecha de eliminación. Si la Academia contrata un plan dentro de los **{{plan.trialDeleteDays}} días calendario** siguientes a la suspensión, Gafda vuelve a encender la Plataforma con todos sus datos. Si en ese plazo no contrata un plan, el contrato termina y Gafda elimina la instalación, la base de datos y las fotos; las copias de seguridad se eliminan al cumplirse su ciclo de 30 días. Hasta la fecha de eliminación, la Academia puede pedir a Gafda, por los canales de soporte, una copia de sus datos en formato de hoja de cálculo. El plazo de 60 días de la cláusula 9.3 no se aplica a la prueba.\n',
    ],
    [
      '9.3. Al terminar, la Academia tiene **60 días**',
      '9.3. Al terminar un plan contratado, la Academia tiene **60 días**',
    ],
  ],
);

export const DPA_TEMPLATE_1_1 = amend(
  DPA_TEMPLATE,
  [
    'El envío de correos pasa de Mailtrap a Resend (Plus Five Five, Inc., Estados Unidos) (cláusula 4.1).',
    'El servicio se identifica como Acadexy, producto de Gafda E.I.R.L. (cláusula 1).',
    'Fin del encargo de una prueba gratuita no contratada: los datos se eliminan 15 días después de suspendido el acceso, conforme a la cláusula 4.5 de los Términos (cláusula 6).',
  ],
  [
    [
      'solo para prestarle la Plataforma:',
      'solo para prestarle la Plataforma **{{provider.productName}}**:',
    ],
    [
      '| Mailtrap (Railsware) | Envío de correos transaccionales | {{terms.mailtrapLocation}} |',
      '| Resend (Plus Five Five, Inc.) | Envío de correos transaccionales | {{terms.resendLocation}} |',
    ],
    [
      'salvo obligación legal de conservarlos.\n',
      'salvo obligación legal de conservarlos.\n\nSi la Academia usó la Plataforma solo durante la prueba gratuita y no contrató un plan, el encargo termina y Gafda elimina los datos **{{plan.trialDeleteDays}} días calendario** después de suspendido el acceso del personal, conforme a la cláusula 4.5 de los Términos y Condiciones del Servicio. Hasta esa fecha, la Academia puede pedir la copia de sus datos indicada en el párrafo anterior.\n',
    ],
  ],
);

export const PRIVACY_TEMPLATE_1_1 = amend(
  PRIVACY_TEMPLATE,
  [
    'El sistema se identifica como Acadexy, de Gafda E.I.R.L. (punto 1).',
    'Si la academia prueba el sistema y no lo contrata, los datos registrados en él se eliminan 15 días después de terminada la prueba (punto 7).',
  ],
  [
    [
      'Para el sistema de asistencia y pagos usamos la plataforma de **{{provider.legalName}}**',
      'Para el sistema de asistencia y pagos usamos **{{provider.productName}}**, la plataforma de **{{provider.legalName}}**',
    ],
    [
      'para atender pagos pendientes, reclamos u obligaciones legales. Después se eliminan.\n',
      'para atender pagos pendientes, reclamos u obligaciones legales. Después se eliminan.\n\nSi la academia está probando el sistema y decide no contratarlo, los datos registrados en él se eliminan de la plataforma **{{plan.trialDeleteDays}} días** después de que la academia deja de tener acceso al terminar la prueba.\n',
    ],
  ],
);
