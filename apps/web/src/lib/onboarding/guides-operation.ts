import { isPool } from '@/lib/tenancy/host';
import type { GuideDefinition } from './guide-types';

/** F25 · guides of the daily work of the staff: scanner, attendance, payments, reports, plan. */
export const OPERATION_GUIDES = {
  'admin.scanner': {
    title: 'Escáner QR',
    summary: 'Tomar la asistencia con el celular o un lector.',
    routes: ['/admin/escaner'],
    steps: [
      {
        target: 'scanner-header',
        title: 'Escáner del local',
        body: 'La asistencia se registra en el local que ves aquí. Si atiendes varios, cámbialo con el selector de local.',
      },
      {
        target: 'scanner-roster',
        title: 'Funciona sin Internet',
        body: 'Al abrir el escáner se guarda una copia de los alumnos en este equipo. Si se corta la conexión, las lecturas se guardan y se envían solas al volver.',
      },
      {
        target: 'scanner-camera',
        title: 'Apunta al código QR',
        body: 'El alumno muestra su QR desde el celular o impreso. Verás el resultado en color con sonido: verde registrado, ámbar con aviso y rojo rechazado. También funciona un lector QR USB o Bluetooth.',
      },
      {
        target: 'scanner-hint',
        title: 'Cuota vencida',
        body: 'Si el alumno debe una cuota, el sistema te avisa al registrarlo, pero la asistencia se guarda igual. Si el local lo tiene activado, al apoderado le llega un correo con la asistencia.',
        side: 'top',
      },
      {
        target: 'scanner-sound',
        title: 'Sonido y asistencias del día',
        body: 'Silencia o activa los sonidos. Desde «Asistencias del día» corriges o registras a mano a quien olvidó su QR.',
        side: 'bottom',
        align: 'end',
      },
    ],
  },
  'admin.attendance': {
    title: 'Asistencias',
    summary: 'Revisar, corregir y pasar lista por clase.',
    routes: ['/admin/asistencia'],
    steps: [
      {
        target: 'page-header',
        title: 'Asistencias',
        body: 'Todas las asistencias del día elegido, del escáner y las registradas a mano.',
      },
      {
        target: 'roll-call',
        title: 'Lista de una clase',
        body: 'Elige un grupo y pulsa «Abrir lista» para ver quién vino y quién falta, y marcar a mano a quien no trajo su QR.',
      },
      {
        target: 'page-filters',
        title: 'Día y estado',
        body: 'Cambia el día y filtra por estado de la asistencia.',
      },
      {
        target: 'page-list',
        title: 'Corregir una asistencia',
        body: 'Con «Corregir» cambias el estado de una asistencia. Cada cambio queda en la auditoría con quién lo hizo.',
        side: 'top',
      },
    ],
  },
  'admin.billing': {
    title: 'Cuotas y pagos',
    summary: 'Cuotas, cobros, recibos y avisos de deuda.',
    routes: ['/admin/pagos'],
    steps: [
      {
        target: 'page-header',
        title: 'Cuotas y pagos',
        body: 'Las cuotas se generan solas según el plan de cada alumno. Aquí cobras, revisas deudas y ves los pagos recibidos.',
      },
      {
        target: 'page-action',
        title: 'Registrar pago',
        body: 'Elige al alumno y la cuota; puedes recibir un pago a cuenta. Al guardar obtienes el recibo para imprimir o compartir.',
        side: 'left',
      },
      {
        target: 'page-action-2',
        title: 'Nuevo cargo',
        body: 'Para cobros que no son la mensualidad: matrícula, uniforme, torneos…',
        side: 'left',
      },
      {
        target: 'billing-views',
        title: 'Qué ver',
        body: '«Cuotas y cargos» muestra lo que falta cobrar (con «Enviar avisos a todos los morosos»); «Pagos recibidos», lo cobrado y sus recibos; «Deudores», a quién recordar el pago por WhatsApp.',
      },
    ],
  },
  'admin.reports': {
    title: 'Reportes',
    summary: 'Descargas en Excel o CSV.',
    routes: ['/admin/reportes'],
    steps: [
      {
        target: 'page-header',
        title: 'Reportes',
        body: 'Descarga los datos del local elegido en Excel o CSV.',
      },
      {
        target: 'reports-privacy',
        title: 'Datos protegidos',
        body: 'Los reportes tienen datos de menores: guárdalos en un lugar seguro. Cada descarga queda en la auditoría.',
      },
      {
        target: 'reports-cards',
        title: 'Cuatro reportes',
        body: 'Padrón de alumnos, Asistencia, Pagos recibidos y Morosidad. Elige el rango de fechas y el formato en cada tarjeta.',
        side: 'top',
      },
    ],
  },
  'admin.my-plan': {
    title: 'Mi plan',
    summary: 'Plan, alumnos usados y documentos.',
    routes: ['/admin/mi-plan'],
    steps: [
      {
        target: 'page-header',
        title: 'Mi plan',
        body: 'El estado del servicio de la academia: plan, vencimiento y alumnos usados.',
      },
      {
        target: 'plan-status',
        title: isPool() ? 'Estado del plan' : 'Estado y licencia',
        body: isPool()
          ? 'Aquí ves cuántos alumnos usas del límite y hasta cuándo está pagado. Para contratar, renovar o cambiar de plan, escríbele a Acadexy desde «Planes».'
          : 'Aquí ves cuántos alumnos usas del límite y hasta cuándo está pagado. El administrador del sistema activa aquí la licencia que le envía el proveedor del sistema.',
      },
      {
        target: 'plan-licenses',
        title: 'Licencias activadas',
        body: 'Las últimas licencias, la vigente primero. «Ver todas» muestra el historial completo.',
      },
      {
        target: 'plan-catalog',
        title: 'Mejorar de plan',
        body: 'Compara los planes y pide el cambio por WhatsApp o correo: tus datos se conservan.',
        side: 'top',
      },
      {
        target: 'plan-billing',
        title: 'Datos de facturación',
        body: 'Un resumen de los datos con los que se emite tu comprobante. «Ver todos los datos» muestra el resto.',
      },
      {
        target: 'plan-legal',
        title: 'Documentos aceptados',
        body: 'Cada documento con su versión vigente y su copia exacta. Las aceptaciones anteriores quedan en «Historial».',
      },
    ],
  },
} as const satisfies Record<string, GuideDefinition>;
