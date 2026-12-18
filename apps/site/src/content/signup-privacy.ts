import { PRODUCT, SIGNUP_PRIVACY_VERSION } from '@alq/shared';

/**
 * F32 · privacy notice of the signup form (Ley 29733 and DS 016-2024-JUS). Here Gafda is the
 * controller of the data of whoever registers an academy (in the system it is the processor of
 * the academy). Version = `SIGNUP_PRIVACY_VERSION`, sent with every signup. B42 (`registro-1.1`): the
 * instant trial (24 h until the email is confirmed, Railway). Approved by the lawyer on
 * 17-dic-2026 together with the legal documents 1.2.
 */
const c = PRODUCT.company;

export const SIGNUP_PRIVACY = {
  version: SIGNUP_PRIVACY_VERSION,
  updated: 'diciembre de 2026',
  sections: [
    {
      title: 'Quién es responsable',
      body: [
        `${c.legalName} (RUC ${c.ruc}), con domicilio en ${c.address}, titular de ${PRODUCT.name}, es responsable de los datos que escribes en el formulario de registro de ${PRODUCT.domain}.`,
      ],
    },
    {
      title: 'Qué datos pedimos',
      body: [
        'Del titular o la empresa que contrata: nombre o razón social, documento (DNI, carné de extranjería o RUC), domicilio fiscal, correo y celular; de una empresa, también el nombre y el documento de su representante legal.',
        'De la academia: nombre, iniciales, color, provincia, si tiene logo, el correo para las respuestas de las familias y el nombre y correo de su administrador.',
        'No pedimos datos de alumnos ni de familias en este formulario.',
      ],
    },
    {
      title: 'Para qué los usamos',
      body: [
        'Para preparar el sistema de tu academia (prueba gratis o plan contratado), comunicarnos contigo sobre el registro, emitir el contrato y los comprobantes de pago si contratas, y atender tus consultas.',
        'No los usamos para publicidad de terceros ni los vendemos.',
      ],
    },
    {
      title: 'Quién más los trata',
      body: [
        'Para recibir el formulario usamos proveedores que los tratan por nuestro encargo: Cloudflare, Inc. (alojamiento del sitio y verificación contra robots), Plus Five Five, Inc. (Resend, envío de los correos del registro), Railway Corporation (servidores del sistema, cuando la prueba gratis se crea en línea) y Google LLC (buzón de correo de Gafda). Están en Estados Unidos, por lo que hay transferencia internacional de datos.',
      ],
    },
    {
      title: 'En tu navegador y por WhatsApp',
      body: [
        'Mientras llenas el formulario, lo que escribes se guarda solo en tu navegador para que no lo pierdas, salvo los números de documento, hasta 7 días o hasta que lo envíes o pulses "Borrar formulario". Nosotros no recibimos ese borrador.',
        `Si el envío en línea no funciona, puedes enviarnos el resumen por WhatsApp o copiarlo. En ese caso tú decides compartir tus datos por ese medio: el mensaje pasa por WhatsApp (WhatsApp LLC, del grupo Meta, en Estados Unidos) hasta nuestro número ${PRODUCT.whatsappDisplay}, y lo tratamos para los mismos fines.`,
      ],
    },
    {
      title: 'Cuánto tiempo los guardamos',
      body: [
        'Si pides la prueba gratis en línea, el sistema guarda tu registro hasta 24 horas mientras confirmas tu correo. Al confirmarlo se crea tu academia con esos datos; si no lo confirmas, se borran del sistema.',
        'Si contratas, mientras dure el servicio y luego los plazos de los documentos del servicio y las obligaciones tributarias.',
        'Si no llegas a contratar, hasta 1 año desde el registro; después los eliminamos.',
      ],
    },
    {
      title: 'Tus derechos',
      body: [
        `Puedes pedir acceso, rectificación, cancelación u oposición escribiendo a ${PRODUCT.email}, con una copia de tu documento. Si no quedas conforme con la respuesta, puedes acudir a la Autoridad Nacional de Protección de Datos Personales.`,
      ],
    },
    {
      title: 'Si no das tus datos',
      body: [
        'Los datos marcados como obligatorios son necesarios para crear tu cuenta. Sin ellos no podemos preparar el sistema de tu academia.',
      ],
    },
  ],
} as const;
