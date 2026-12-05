import { BRAND } from '@alq/shared';
import type { GuideDefinition } from './guide-types';

/**
 * F25 · guides of the staff screens, in the order the software is set up and used. Texts in
 * Spanish (Peru), short and in second person; every name of a button or section is the one on
 * screen. Targets: `data-tour` attributes (`page-header`, `page-action`, `page-filters`,
 * `page-list` repeat on every list screen).
 */
export const ADMIN_GUIDES = {
  'admin.overview': {
    title: 'Recorrido general',
    summary: 'Menú, selector de local, búsqueda (Ctrl+K) y resumen del periodo.',
    routes: ['/admin'],
    steps: [
      {
        title: `Bienvenido al sistema de ${BRAND.name}`,
        body: 'En un minuto te mostramos dónde está cada cosa. Usa las flechas del teclado o los botones, y sal cuando quieras con Esc.',
      },
      {
        target: ['nav', 'nav-toggle'],
        title: 'Menú principal',
        body: 'Las secciones siguen el trabajo diario: «Asistencia» para el escáner y las listas, «Academia» para alumnos, grupos y pagos, y «Administración» para locales, usuarios y tu plan.',
        side: 'right',
      },
      {
        target: 'site-selector',
        title: 'Selector de local',
        body: 'El local con el que trabajas. Si tienes varios, elige uno para ver solo sus datos o todos juntos: las listas, el panel y los reportes respetan esta elección.',
        side: 'bottom',
      },
      {
        target: 'search',
        title: 'Búsqueda inteligente',
        body: 'Desde cualquier pantalla: pulsa Ctrl+K (⌘K en Mac) o este botón, escribe un nombre, DNI o celular y abre la ficha con Enter.',
        side: 'bottom',
      },
      {
        target: 'period',
        title: 'Periodo del resumen',
        body: 'Elige Hoy, 7 días, 30 días o 12 meses: los números de arriba se comparan con el periodo anterior del mismo largo.',
        side: 'bottom',
      },
      {
        target: 'kpis',
        title: 'Resumen del periodo',
        body: 'Alumnos activos, asistencia, ingresos, nuevos alumnos y deuda vencida del local elegido. Cada gráfico de abajo tiene «Ver tabla» con los números exactos.',
      },
      {
        target: 'overdue',
        title: 'Mayores deudas vencidas',
        body: 'Los alumnos que más deben. Abre su ficha para cobrar o enviarle un aviso de deuda.',
        side: 'top',
      },
      {
        target: 'notifications',
        title: 'Notificaciones',
        body: 'Avisos del sistema: pagos, documentos, alumnos por anonimizar y más. El número indica los que no has leído.',
        side: 'bottom',
      },
      {
        target: 'getting-started',
        title: 'Primeros pasos',
        body: 'Tu lista para dejar el sistema listo. Cada paso se marca solo cuando lo completas.',
      },
      {
        target: 'help',
        title: 'La ayuda siempre a mano',
        body: 'Con este botón vuelves a ver la guía de la pantalla en la que estás, abres las de las demás o reinicias todas.',
        side: 'bottom',
        align: 'end',
      },
    ],
  },
  'admin.sites': {
    title: 'Locales',
    summary: 'Sedes, ubicación y reglas de asistencia y pagos.',
    routes: ['/admin/locales'],
    steps: [
      {
        target: 'page-header',
        title: 'Locales de la academia',
        body: 'Cada local tiene sus propios alumnos, grupos, pagos y administrador. Aquí los registras y revisas.',
      },
      {
        target: 'page-action',
        title: 'Nuevo local',
        body: 'Registra el código, la dirección y el enlace del mapa. En «Reglas del local» defines la tolerancia de tardanza, cuándo abre el ingreso, la gracia de pago y las recuperaciones.',
        side: 'left',
      },
      {
        target: 'page-filters',
        title: 'Buscar y filtrar',
        body: 'Busca por nombre, código o distrito y filtra por estado.',
      },
      {
        target: 'page-list',
        title: 'Tus locales',
        body: 'Cada tarjeta muestra el estado y la ubicación. Ábrela para ver el detalle o editarla.',
        side: 'top',
      },
    ],
  },
  'admin.users': {
    title: 'Usuarios',
    summary: 'Cuentas del personal y acceso de las familias.',
    routes: ['/admin/usuarios'],
    steps: [
      {
        target: 'page-header',
        title: 'Usuarios',
        body: 'Las cuentas del personal y el estado de las cuentas del portal de las familias.',
      },
      {
        target: 'page-action',
        title: 'Nuevo usuario',
        body: 'Elige el rol: el administrador general ve todos los locales sin modificar nada; el administrador de local gestiona solo los locales que le asignes. El sistema genera una contraseña temporal que se cambia en el primer ingreso.',
        side: 'left',
      },
      {
        target: 'page-filters',
        title: 'Filtros',
        body: 'Busca por nombre o correo y filtra por rol, local o estado (activos, bloqueados o inactivos).',
      },
      {
        target: 'page-list',
        title: 'Acciones de cada cuenta',
        body: 'Desde cada fila puedes editar, restablecer la contraseña, desbloquear o eliminar la cuenta.',
        side: 'top',
      },
    ],
  },
  'admin.fee-plans': {
    title: 'Planes de cuota',
    summary: 'Cuánto y cómo se cobra cada mes.',
    routes: ['/admin/planes'],
    steps: [
      {
        target: 'page-header',
        title: 'Planes de cuota',
        body: 'Un plan define el monto y la forma de cobro. Al matricular a un alumno eliges su plan, y el sistema genera sus cuotas cada mes.',
      },
      {
        target: 'page-action',
        title: 'Nuevo plan',
        body: 'Elige «Mensual desde el día de matrícula» o «Mensual por mes calendario» (con su día de vencimiento). Crea uno por cada tarifa: regular, hermanos, beca…',
        side: 'left',
      },
      {
        target: 'page-list',
        title: 'Planes del local',
        body: 'Edita un plan o archívalo cuando ya no se use: los alumnos que lo tienen no cambian.',
        side: 'top',
      },
    ],
  },
  'admin.groups': {
    title: 'Grupos y horarios',
    summary: 'Clases, horarios, categorías y profesores.',
    routes: ['/admin/grupos'],
    steps: [
      {
        target: 'page-header',
        title: 'Grupos y horarios',
        body: 'Un grupo es una clase con su horario, categoría por año de nacimiento, profesor y cupos. La asistencia del escáner se registra en el grupo del alumno.',
      },
      {
        target: 'page-action',
        title: 'Nuevo grupo',
        body: 'Indica el nombre, los días y horas de clase, la categoría y el profesor. Luego matricula a los alumnos desde su ficha con «Matricular».',
        side: 'left',
      },
      {
        target: 'page-filters',
        title: 'Filtros',
        body: 'Busca por nombre, categoría o profesor y filtra por estado.',
      },
      {
        target: 'page-list',
        title: 'Ficha del grupo',
        body: 'Abre un grupo para ver sus alumnos matriculados, editar su horario o cancelar una clase.',
        side: 'top',
      },
    ],
  },
  'admin.students': {
    title: 'Alumnos',
    summary: 'Registro, ficha, matrícula y código QR.',
    routes: ['/admin/alumnos'],
    steps: [
      {
        target: 'page-header',
        title: 'Alumnos',
        body: 'Todos los alumnos del local elegido. Cada uno tiene su ficha con datos, apoderados, matrículas, pagos y su código QR.',
      },
      {
        target: 'page-action',
        title: 'Nuevo alumno',
        body: 'Registra sus datos y al menos un apoderado (o elige uno que ya existe, para hermanos). Al guardar, el alumno ya tiene su código QR.',
        side: 'left',
      },
      {
        target: 'page-filters',
        title: 'Buscar y filtrar',
        body: 'Busca por nombre o DNI y filtra por estado: activos, suspendidos o retirados.',
      },
      {
        target: 'page-list',
        title: 'La ficha del alumno',
        body: 'Ábrela para matricularlo en un grupo, agregar su foto, mostrar o generar un QR nuevo y crear la cuenta del portal.',
        side: 'top',
      },
    ],
  },
  'admin.guardians': {
    title: 'Apoderados',
    summary: 'Familias, contacto y autorizaciones.',
    routes: ['/admin/apoderados'],
    steps: [
      {
        target: 'page-header',
        title: 'Apoderados',
        body: 'Los padres o apoderados de tus alumnos. Un apoderado nuevo se registra desde la ficha de su hijo.',
      },
      {
        target: 'page-filters',
        title: 'Buscar y filtrar',
        body: 'Busca por nombre, DNI, celular o correo. «Autorización pendiente» muestra a quienes falta aceptar el tratamiento de datos.',
      },
      {
        target: 'page-list',
        title: 'Ficha del apoderado',
        body: 'Ábrela para ver a sus hijos, su contacto y crear su cuenta del portal: recibirá los avisos de asistencia y de pagos.',
        side: 'top',
      },
    ],
  },
  'admin.imports': {
    title: 'Carga masiva',
    summary: 'Alumnos y apoderados desde Excel.',
    routes: ['/admin/carga-masiva'],
    steps: [
      {
        target: 'page-header',
        title: 'Carga masiva',
        body: 'Sube a todos tus alumnos y apoderados de una vez desde un Excel. Primero se revisa el archivo y nada se guarda hasta que confirmes.',
      },
      {
        target: 'import-template',
        title: '1. Descarga la plantilla',
        body: 'Llénala con una fila por alumno y sus apoderados. Respeta los nombres de las columnas.',
      },
      {
        target: 'import-upload',
        title: '2. Sube el archivo',
        body: 'Verás cuántos alumnos se crearán y los problemas por fila (puedes descargarlos), antes de confirmar la carga.',
        side: 'top',
      },
      {
        target: 'import-history',
        title: 'Historial',
        body: 'Cada carga queda registrada con su resultado.',
        side: 'top',
      },
    ],
  },
} as const satisfies Record<string, GuideDefinition>;
