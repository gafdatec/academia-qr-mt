import { MAX_GUARDIANS_PER_STUDENT } from '@alq/shared';
import type { GuideDefinition } from './guide-types';

/**
 * F26 · guides of the record screens ("fichas"). The route is the same for every record
 * (`/admin/alumnos/ficha?id=…`), so the guide is offered the first time the user opens any
 * record of that kind — usually the first one created — and never again by itself (it stays in
 * the help menu). Buttons a role does not have (read-only GENERAL_ADMIN) are skipped.
 */
export const RECORD_GUIDES = {
  'admin.student-record': {
    title: 'Ficha del alumno',
    summary: 'Datos, apoderados, matrículas, pagos, QR y calendario del alumno.',
    routes: ['/admin/alumnos/ficha'],
    steps: [
      {
        target: 'record-header',
        title: 'La ficha del alumno',
        body: 'Arriba, sus datos, su estado y su local, con sus apoderados, su cuenta del portal y su QR a la vista. «Editar» corrige sus datos; «Eliminar» lo oculta sin borrar su historial.',
      },
      {
        target: 'student-photo',
        title: 'Foto',
        body: 'Con «Subir foto» agregas su foto: aparece en el escáner para confirmar quién es. Antes, un apoderado debe autorizar el uso de su imagen.',
        side: 'right',
      },
      {
        target: 'student-guardians',
        title: 'Apoderados',
        body: `«Agregar apoderado» suma uno nuevo o uno ya registrado (hermanos), hasta ${MAX_GUARDIANS_PER_STUDENT}. El principal recibe los avisos de asistencia y pagos.`,
      },
      {
        target: 'record-account',
        title: 'Cuenta del portal',
        body: 'Crea su cuenta para que vea su QR, su horario y sus asistencias en el celular. Solo para alumnos activos.',
      },
      {
        target: 'student-qr',
        title: 'Código QR de asistencia',
        body: '«Mostrar QR» lo abre para descargarlo o para que lo escaneen desde tu pantalla. Si se pierde o alguien más lo tiene, usa «Generar QR nuevo»: el anterior deja de servir.',
      },
      {
        target: 'student-billing',
        title: 'Cuotas y pagos',
        body: 'Lo que debe, sus cuotas y los últimos pagos. Desde aquí registras un pago, creas un cargo o le recuerdas lo vencido por WhatsApp o por correo.',
      },
      {
        target: 'student-enrollments',
        title: 'Grupos y cuotas',
        body: 'Con «Matricular» lo inscribes en un grupo con su plan de cuota. Desde ahí tiene horario y se le generan sus cuotas cada mes.',
      },
      {
        target: 'student-extras',
        title: 'Uniforme',
        body: 'El control del uniforme: el cargo y cada entrega.',
      },
      {
        target: 'student-attendance',
        title: 'Registro de asistencias',
        body: 'Cada asistencia de los últimos 3 meses, del escáner y las registradas a mano. Aquí corriges un registro.',
        side: 'top',
      },
      {
        target: 'student-calendar',
        title: 'Calendario del mes',
        body: 'Cada clase del mes con su estado: presente, tardanza, falta, justificada, recuperación, descanso o cancelada. Toca un día para ver el detalle; debajo, el resumen del mes y sus clases de recuperación.',
        side: 'left',
      },
    ],
  },
  'admin.guardian-record': {
    title: 'Ficha del apoderado',
    summary: 'Contacto, hijos, autorizaciones y cuenta del portal.',
    routes: ['/admin/apoderados/ficha'],
    steps: [
      {
        target: 'record-header',
        title: 'La ficha del apoderado',
        body: 'Su documento y su contacto. Mantén al día el celular y el correo: si «Avisos por correo» está en Sí, ahí recibe los avisos.',
      },
      {
        target: 'record-actions',
        title: 'Editar o eliminar',
        body: '«Editar» corrige sus datos. Para eliminarlo, primero quítalo de las fichas de sus hijos.',
      },
      {
        target: 'guardian-children',
        title: 'Hijos',
        body: 'Sus hijos en tus locales, con el parentesco y si es el apoderado principal. Toca un nombre para abrir la ficha del alumno.',
      },
      {
        target: 'guardian-consents',
        title: 'Autorizaciones',
        body: 'Registra su autorización de tratamiento de datos (necesaria para crearle la cuenta) y, si la da, la de la foto de sus hijos.',
      },
      {
        target: 'record-account',
        title: 'Cuenta del portal',
        body: 'Con su cuenta ve el QR, el horario, las asistencias y los pagos de sus hijos. Se crea después de registrar la autorización de datos.',
      },
    ],
  },
  'admin.group-record': {
    title: 'Ficha del grupo',
    summary: 'Horario semanal, alumnos matriculados y lista de asistencia.',
    routes: ['/admin/grupos/ficha'],
    steps: [
      {
        target: 'record-header',
        title: 'La ficha del grupo',
        body: 'Su categoría, su local, los alumnos que ocupan sus cupos, los años de nacimiento que acepta y el profesor.',
      },
      {
        target: 'record-actions',
        title: 'Acciones del grupo',
        body: '«Lista de asistencia» abre la lista de la clase para marcar quién vino; «Cancelar clase» registra que una clase no se dictará; «Editar» cambia sus datos.',
      },
      {
        target: 'group-schedules',
        title: 'Horario semanal',
        body: 'Los días y horas de clase. «Agregar clase» suma un horario; con él la asistencia se marca puntual o tarde.',
      },
      {
        target: 'group-roster',
        title: 'Alumnos matriculados',
        body: 'Quiénes están inscritos en el grupo. Para matricular a alguien, abre su ficha en Alumnos y usa «Matricular».',
        side: 'top',
      },
    ],
  },
} as const satisfies Record<string, GuideDefinition>;
