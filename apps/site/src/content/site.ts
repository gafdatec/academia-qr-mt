import { PRODUCT, TRIAL_STUDENT_LIMIT, UNPAID_TRIAL_DELETE_DAYS } from '@alq/shared';

/**
 * F27 · Acadexy public site: every fact shown on the page lives here (contact, sports, FAQ) or
 * comes from `@alq/shared` (plans, trial days). Acadexy is Gafda E.I.R.L.'s product name, not an
 * academy brand, so it does not belong in `packages/shared/src/brand.ts`.
 */
export const SITE = {
  // B25 (decision 55): Acadexy is a product of Gafda E.I.R.L.; both come from `PRODUCT`.
  name: PRODUCT.name,
  company: PRODUCT.company.legalName,
  legalName: PRODUCT.company.legalName,
  ruc: PRODUCT.company.ruc,
  city: 'Huancayo, Junín, Perú',
  email: PRODUCT.email,
  whatsapp: PRODUCT.whatsapp,
  whatsappDisplay: PRODUCT.whatsappDisplay,
  supportHours: 'Lunes a sábado, de 9:00 a 18:00',
  title: 'Acadexy | Asistencia con QR y control de pagos para academias deportivas',
  description:
    'Sistema web para academias deportivas: asistencia con QR desde el celular, aviso a los padres por correo, cuotas y vencimientos, varias sedes y portal de familias. Prueba gratis.',
} as const;

export function waLink(message: string): string {
  return `https://wa.me/${SITE.whatsapp}?text=${encodeURIComponent(message)}`;
}

export const WA_TRIAL = waLink(
  'Hola, quiero la prueba gratis de Acadexy para mi academia. ¿Qué datos necesitan?',
);
/** F32: the signup form of the site (B28 mails it to Gafda). */
export const REGISTER_PATH = '/registro';
/** B33 · buyer's web access to Gafda's electronic invoices (one year). */
export const RECEIPTS_PATH = '/comprobantes';

export const WA_DEMO = waLink('Hola, quiero ver una demostración de Acadexy para mi academia.');

export interface SportPhoto {
  id: string;
  name: string;
  alt: string;
}

/** Photos in `public/fotos/<id>-<width>.webp` (generated images, people are not real). */
export const SPORTS: readonly SportPhoto[] = [
  { id: 'futbol', name: 'Fútbol', alt: 'Niño conduce el balón entre conos en un entrenamiento' },
  { id: 'voley', name: 'Vóley', alt: 'Jugadora salta a rematar en la red durante la práctica' },
  { id: 'natacion', name: 'Natación', alt: 'Niños nadan estilo libre en una piscina con carriles' },
  { id: 'basquet', name: 'Básquet', alt: 'Niño dribla entre conos en una cancha al atardecer' },
  {
    id: 'karate',
    name: 'Artes marciales',
    alt: 'Niños de karate hacen una patada frontal en el dojo',
  },
];

export const MORE_SPORTS = ['Tenis', 'Gimnasia', 'Atletismo', 'Danza', 'Ajedrez', 'Ciclismo'];

export const PHOTO_WIDTHS = { wide: [720, 1340], tall: [520, 960] } as const;

export const FEATURES = [
  {
    title: 'Sin aplicaciones que instalar',
    text: 'Todo funciona en el navegador. El encargado escanea con la cámara de su celular o con un lector USB en la recepción.',
  },
  {
    title: 'Sigue funcionando sin internet',
    text: 'Si se cae la señal en la entrada, el escáner sigue registrando y envía las asistencias cuando vuelve la conexión.',
  },
  {
    title: 'Varias sedes, un solo panel',
    text: 'Cada sede tiene sus alumnos y su administrador. El administrador general revisa todas y elige cuál ver.',
  },
  {
    title: 'Portal para padres y alumnos',
    text: 'Horarios, asistencias, el QR de cada hijo y la fecha del próximo pago, siempre a mano.',
  },
  {
    title: 'Con la marca de tu academia',
    text: 'Tu nombre, tu logo y tu color en el sistema, el portal y los correos que reciben las familias.',
  },
  {
    title: 'Carga masiva desde Excel',
    text: 'Sube a todos tus alumnos y apoderados con una plantilla, sin escribirlos uno por uno.',
  },
] as const;

export const USE_STEPS = [
  {
    title: 'Registra a tus alumnos',
    text: 'Con su horario, su grupo y su apoderado. Cada alumno recibe un QR único que lleva en su celular o impreso.',
  },
  {
    title: 'Escanea en la entrada',
    text: 'El encargado abre el escáner y apunta al QR. Cada llegada queda con la hora y la sede, sin pasar lista en papel.',
  },
  {
    title: 'La familia se entera',
    text: 'El apoderado recibe un correo cuando su hijo llega. Si la cuota está vencida, el encargado ve el aviso en ese momento.',
  },
] as const;

export const START_STEPS = [
  {
    title: 'Registra tu academia',
    text: 'Llena el formulario con los datos de tu academia (o escríbenos por WhatsApp).',
  },
  {
    title: 'Preparamos tu sistema',
    text: 'Con el nombre, el logo y el color de tu academia, y tu usuario de administrador.',
  },
  {
    title: 'Úsalo gratis',
    text: `Carga hasta ${TRIAL_STUDENT_LIMIT} alumnos y toma asistencia de verdad durante la prueba, sin tarjeta.`,
  },
  {
    title: 'Elige tu plan',
    text: 'Pagas, activas tu licencia en “Mi plan” y sigues con los mismos datos. Nada se pierde.',
  },
] as const;

export const FAQS: readonly { q: string; a: string }[] = [
  {
    q: '¿Sirve para cualquier deporte?',
    a: 'Sí. Acadexy trabaja con alumnos, grupos, horarios y cuotas, así que funciona igual para fútbol, vóley, natación, artes marciales, danza o cualquier disciplina con clases.',
  },
  {
    q: '¿Tengo que instalar una aplicación?',
    a: 'No. Funciona desde el navegador del celular, la tablet o la computadora. El alumno muestra su QR en su celular o impreso y el encargado lo escanea con la cámara o con un lector USB.',
  },
  {
    q: '¿Y si se va el internet en la entrada?',
    a: 'El escáner sigue funcionando sin conexión y envía las asistencias en cuanto vuelve la señal.',
  },
  {
    q: '¿Qué pasa si un alumno no ha pagado la cuota?',
    a: 'Al escanear su QR, el encargado ve un aviso de cuota vencida. La asistencia se registra igual: tú decides cómo conversarlo con la familia.',
  },
  {
    q: '¿Cómo se enteran los padres de que su hijo llegó?',
    a: 'El apoderado principal recibe un correo cuando su hijo llega (uno por día). En su portal ve horarios, asistencias, el QR de cada hijo y su próxima fecha de pago.',
  },
  {
    q: '¿Qué pasa cuando termina la prueba?',
    a: `Si eliges un plan, lo activamos y sigues usando el mismo sistema con todos tus datos. Si no, al día siguiente tu personal deja de tener acceso y tus datos se guardan ${UNPAID_TRIAL_DELETE_DAYS} días más por si decides contratar: si lo haces, sigues con todo como lo dejaste. Después, se borran.`,
  },
  {
    q: '¿Cuántos alumnos puedo cargar en la prueba?',
    a: `Hasta ${TRIAL_STUDENT_LIMIT} alumnos, el tope del plan Básico, aunque pienses contratar Estándar o Ilimitado. Al activar tu plan, el límite pasa a ser el del plan y sigues con los mismos datos.`,
  },
  {
    q: '¿Mis datos y los de los alumnos están protegidos?',
    a: 'Los datos de cada academia están separados y ninguna otra academia puede verlos. Cada persona entra con su rol y trabajamos con documentos de tratamiento de datos según la Ley 29733 de Protección de Datos Personales del Perú.',
  },
  {
    q: '¿Los precios incluyen IGV?',
    a: 'Sí. Los precios que ves ya incluyen el IGV: es lo que pagas al mes o al año. Gafda E.I.R.L. te emite boleta o factura electrónica, que muestra el valor y el IGV por separado.',
  },
  {
    q: '¿Puedo cambiar de plan?',
    a: 'Puedes pasar a un plan superior cuando lo necesites. Si quieres bajar de plan, se aplica al renovar y no se borra ningún dato.',
  },
];
