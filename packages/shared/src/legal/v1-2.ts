import { amendLegal } from './amend.js';
import { DPA_TEMPLATE_1_1, PRIVACY_TEMPLATE_1_1, TERMS_TEMPLATE_1_1 } from './v1-1.js';

/**
 * B42 (ADR-0001) · version 1.2 of the three documents: the academies share one system (logical
 * separation) unless a dedicated installation is agreed, what an unpaid trial keeps working, the
 * monthly emails of each plan and the encrypted copy kept after a deletion.
 * Approved by Gafda's lawyer on 17-dic-2026 and in force since that day: Acadexy had no clients,
 * so there was nobody to give the 30 days of notice (Terms 10.1, DPA 4.3). Any change from here on
 * is a new version. A pool needs 1.2: 1.1 promises "its own installation".
 */
export const V1_2_EFFECTIVE_FROM = '2026-12-17';

export const TERMS_TEMPLATE_1_2 = amendLegal(
  TERMS_TEMPLATE_1_1,
  '1.2',
  V1_2_EFFECTIVE_FROM,
  [
    'La Plataforma se presta en un sistema compartido entre academias, con los datos de cada una separados; una instalación dedicada se acuerda por escrito (cláusula 1.3).',
    'Cada plan incluye una cantidad de correos al mes; al agotarse, los avisos siguen en el portal (nueva cláusula 2.5).',
    'Un pago puede activarse directamente en la Plataforma, sin licencia digital (cláusula 3.2).',
    'Prueba no contratada: en el sistema compartido se suspende el acceso del personal y las familias conservan el portal hasta la eliminación; una instalación dedicada se apaga (cláusula 4.5).',
    'Al terminar el contrato se eliminan los datos de la Academia, no el sistema compartido (cláusula 9.3).',
  ],
  [
    [
      '1.3. Cada Academia tiene su propia instalación y base de datos. La Plataforma se presenta',
      '1.3. La Plataforma funciona en un sistema compartido por varias academias. Los datos de cada Academia se guardan separados de forma lógica: cada registro está asociado a su Academia, y la aplicación y la base de datos impiden que una academia vea o cambie los datos de otra. Si las partes lo acuerdan por escrito, Gafda presta el servicio en una instalación y una base de datos dedicadas a la Academia. La Plataforma se presenta',
    ],
    [
      'los periodos ya pagados no cambian.\n',
      'los periodos ya pagados no cambian.\n\n2.5. **Correos.** En el sistema compartido, cada plan incluye una cantidad de correos por mes calendario: {{plan.basic.emails}} en el plan {{plan.basic.name}}, {{plan.standard.emails}} en el plan {{plan.standard.name}}, {{plan.multisite.emails}} en el plan {{plan.multisite.name}} y {{plan.trialEmails}} durante la prueba gratuita. La Plataforma avisa a la Academia al acercarse a la cantidad incluida. Al agotarse, los avisos a las familias se muestran solo en el portal hasta el mes siguiente; los correos de acceso a la cuenta y los de documentos legales se siguen enviando.\n',
    ],
    [
      '3.2. Cada pago se activa con una licencia digital que Gafda envía a la Academia o instala directamente. La licencia indica el plan,',
      '3.2. Gafda activa cada pago directamente en la Plataforma o, en una instalación dedicada, con una licencia digital que envía a la Academia o instala. La activación indica el plan,',
    ],
    [
      'Gafda suspende el servicio ese mismo día: apaga la Plataforma de la Academia, de modo que ni el personal ni las familias pueden ingresar, y conserva la base de datos.',
      'Gafda suspende ese mismo día el acceso del personal y conserva los datos. En el sistema compartido, los padres, apoderados y alumnos pueden seguir viendo el código QR y el horario hasta la fecha de eliminación; en una instalación dedicada, Gafda apaga la Plataforma de la Academia y nadie puede ingresar.',
    ],
    [
      'Gafda vuelve a encender la Plataforma con todos sus datos.',
      'Gafda restablece el acceso con todos sus datos.',
    ],
    [
      'Gafda elimina la instalación, la base de datos y las fotos;',
      'Gafda elimina los datos de la Academia, incluidas las fotos, y la instalación dedicada si la hubiera;',
    ],
    [
      'Luego Gafda elimina la instalación, la base de datos, las fotos',
      'Luego Gafda elimina los datos de la Academia, las fotos',
    ],
    [
      'solo para mostrarlos dentro de su instalación.',
      'solo para mostrarlos dentro de la Plataforma.',
    ],
  ],
);

export const DPA_TEMPLATE_1_2 = amendLegal(
  DPA_TEMPLATE_1_1,
  '1.2',
  V1_2_EFFECTIVE_FROM,
  [
    'Se describe cómo se separan los datos de cada academia en el sistema compartido (cláusula 3.3).',
    'Copias de seguridad comunes del sistema compartido: para qué se usan y cuánto duran (cláusula 3.3).',
    'Nuevo subencargado: Google LLC, solo para guardar una copia cifrada de una academia dada de baja (cláusula 4.1).',
    'Al dar de baja una academia, Gafda puede guardar una copia cifrada por un máximo de 60 días (cláusula 6).',
  ],
  [
    [
      'copias de seguridad diarias con 30 días de retención.',
      'copias de seguridad diarias con 30 días de retención. En el sistema compartido, además: cada registro está asociado a una sola academia; la base de datos aplica reglas de acceso por academia, aparte de las de la aplicación; las sesiones y los códigos QR de una academia no sirven en otra; y las fotos se guardan en una carpeta propia de cada academia. Las copias de seguridad del sistema compartido contienen datos de varias academias y se usan solo para recuperar el servicio.',
    ],
    [
      '| {{terms.resendLocation}} |\n',
      '| {{terms.resendLocation}} |\n| Google LLC (Google Drive) | Custodia temporal de la copia cifrada de una academia dada de baja (cláusula 6); Google no tiene la clave | Estados Unidos |\n',
    ],
    [
      'salvo obligación legal de conservarlos.\n',
      'salvo obligación legal de conservarlos.\n\nPara poder entregar esa copia o corregir una baja pedida por error, Gafda puede guardar una copia cifrada de los datos, sin las fotos, por un máximo de **60 días** después de la baja. Al cumplirse ese plazo la elimina.\n',
    ],
  ],
);

export const PRIVACY_TEMPLATE_1_2 = amendLegal(
  PRIVACY_TEMPLATE_1_1,
  '1.2',
  V1_2_EFFECTIVE_FROM,
  [
    'Se explica que el sistema atiende a varias academias y que los datos de cada una están separados (puntos 1 y 8).',
  ],
  [
    [
      'que guarda los datos por encargo nuestro y no puede usarlos para nada más.',
      'que guarda los datos por encargo nuestro y no puede usarlos para nada más. Ese sistema puede atender a varias academias; los datos de la nuestra están separados y ninguna otra academia puede verlos.',
    ],
    [
      'Acceso con contraseña y por roles, conexión cifrada,',
      'Acceso con contraseña y por roles, datos separados por academia, conexión cifrada,',
    ],
  ],
);
