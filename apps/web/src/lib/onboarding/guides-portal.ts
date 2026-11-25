import type { UserRole } from '@alq/shared';
import type { GuideDefinition } from './guide-types';

const guardian = (role: UserRole) => role === 'GUARDIAN';

/**
 * F25 · guides of the family portal (guardians and students, mostly on a phone). A guardian
 * with one child sees the record on the home screen; with several, one card per child: the
 * steps of the missing layout are skipped.
 */
export const PORTAL_GUIDES = {
  'portal.home': {
    title: 'Tu portal',
    summary: (role) =>
      guardian(role)
        ? 'QR, horario, asistencias y pagos de tus hijos.'
        : 'Tu QR, horario y asistencias.',
    routes: ['/portal', '/portal/alumno'],
    steps: [
      {
        title: 'Te damos la bienvenida',
        body: (role) =>
          guardian(role)
            ? 'Desde aquí sigues a tus hijos en la academia: su código QR, el horario, las asistencias y los pagos. Te mostramos cómo en unos segundos.'
            : 'Desde aquí ves tu código QR, tu horario y tus asistencias. Te mostramos cómo en unos segundos.',
      },
      {
        target: 'portal-children',
        title: 'Tus hijos',
        body: 'Cada tarjeta es un hijo. Toca «Ver QR» para mostrar su código o «Horario, asistencias y pagos» para ver su ficha.',
      },
      {
        target: 'portal-child-header',
        title: (role) => (guardian(role) ? 'Ficha de tu hijo' : 'Tu ficha'),
        body: 'Con «Mostrar código QR» abres el código para registrar la asistencia al llegar a la academia.',
      },
      {
        target: 'portal-schedule',
        title: 'Horario',
        body: 'Los días y horas de clase, con el grupo y el profesor.',
      },
      {
        target: 'portal-attendance',
        title: 'Asistencias',
        body: (role) =>
          guardian(role)
            ? 'Cada asistencia registrada en la academia aparece aquí. Si la academia lo tiene activado, al apoderado principal le llega un correo con cada asistencia.'
            : 'Cada asistencia registrada en la academia aparece aquí.',
      },
      {
        target: 'portal-billing',
        title: 'Pagos',
        body: 'Las cuotas con su fecha de vencimiento, lo que falta pagar y los últimos pagos.',
        side: 'top',
      },
      {
        target: 'notifications',
        title: 'Notificaciones',
        body: 'Los avisos de la academia: asistencias, pagos y comunicados.',
        side: 'bottom',
        align: 'end',
      },
      {
        target: 'help',
        title: 'Ayuda',
        body: 'Vuelve a ver esta guía cuando quieras desde este botón.',
        side: 'bottom',
        align: 'end',
      },
    ],
  },
  'portal.qr': {
    title: 'Código QR',
    summary: 'Cómo mostrarlo al llegar, también sin Internet.',
    routes: ['/portal/qr'],
    steps: [
      {
        target: 'portal-qr-picker',
        title: 'Elige al alumno',
        body: 'Si tienes varios hijos, toca el nombre de cada uno para ver su código.',
      },
      {
        target: 'portal-qr-card',
        title: 'Muéstralo al llegar',
        body: 'El encargado del local lo lee con su celular y la asistencia queda registrada. Sube el brillo de la pantalla para que se lea rápido.',
      },
      {
        target: 'portal-qr-card',
        title: 'Funciona sin Internet',
        body: 'El código queda guardado en este celular: lo puedes mostrar aunque no tengas conexión. Es personal, no lo compartas.',
        side: 'top',
      },
    ],
  },
  'portal.profile': {
    title: 'Mi perfil',
    summary: 'Tus datos, contacto, contraseña y autorizaciones.',
    routes: ['/portal/perfil'],
    steps: [
      {
        target: 'portal-profile-data',
        title: 'Mis datos',
        body: 'Tus datos registrados por la academia. Si algo está mal, comunícate con ella.',
      },
      {
        target: 'portal-profile-contact',
        title: 'Contacto',
        body: 'Mantén al día tu celular y tu correo: ahí te llegan los avisos de asistencia y de pagos.',
      },
      {
        target: 'portal-profile-consents',
        title: 'Autorizaciones',
        body: 'Revisa tus autorizaciones, como el tratamiento de datos personales y el uso de la imagen de tus hijos.',
        side: 'top',
      },
      {
        target: 'portal-profile-password',
        title: 'Contraseña',
        body: 'Cámbiala cuando quieras. Nunca la compartas: la academia no te la pedirá.',
        side: 'top',
      },
    ],
  },
} as const satisfies Record<string, GuideDefinition>;
