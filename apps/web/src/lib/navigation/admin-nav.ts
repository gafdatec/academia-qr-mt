import { can, type PermissionAction, type Resource, type UserRole } from '@alq/shared';
import {
  Bell,
  CalendarCheck,
  CalendarX2,
  ChartColumn,
  ClipboardList,
  Contact,
  CreditCard,
  FileSpreadsheet,
  LayoutDashboard,
  type LucideIcon,
  Mail,
  MapPin,
  QrCode,
  RefreshCw,
  ScrollText,
  ShieldOff,
  Smartphone,
  Tags,
  UserCog,
  Users,
  Wallet,
} from 'lucide-react';

export interface AdminNavItem {
  id: string;
  label: string;
  href: string;
  icon: LucideIcon;
  /** The entry is shown only when the role has this permission (same matrix as the API). */
  permission: { resource: Resource; action: PermissionAction };
  /** Task that builds the screen; until then the entry is shown disabled ("Pronto"). */
  pendingTask?: string;
}

export interface AdminNavSection {
  id: string;
  label: string;
  items: AdminNavItem[];
}

/**
 * Admin sidebar (ARQUITECTURA §5 and §9). Hiding an entry is only UX: the API still checks
 * role and site on every request. Spanish URLs, like the rest of the web.
 */
export const ADMIN_NAV: readonly AdminNavSection[] = [
  {
    id: 'general',
    label: 'General',
    items: [
      {
        id: 'dashboard',
        label: 'Panel',
        href: '/admin',
        icon: LayoutDashboard,
        permission: { resource: 'search', action: 'read' },
      },
      {
        id: 'notifications',
        label: 'Notificaciones',
        href: '/admin/notificaciones',
        icon: Bell,
        permission: { resource: 'notifications', action: 'read' },
      },
    ],
  },
  {
    id: 'operation',
    label: 'Asistencia',
    items: [
      {
        id: 'scanner',
        label: 'Escáner QR',
        href: '/admin/escaner',
        icon: QrCode,
        permission: { resource: 'attendance', action: 'write' },
      },
      {
        id: 'attendance',
        label: 'Asistencias',
        href: '/admin/asistencia',
        icon: CalendarCheck,
        permission: { resource: 'attendance', action: 'read' },
      },
      {
        id: 'cancellations',
        label: 'Clases canceladas',
        href: '/admin/clases-canceladas',
        icon: CalendarX2,
        permission: { resource: 'attendance', action: 'read' },
      },
      {
        id: 'sync',
        label: 'Sincronización',
        href: '/admin/sincronizacion',
        icon: RefreshCw,
        permission: { resource: 'attendance', action: 'write' },
      },
    ],
  },
  {
    id: 'academy',
    label: 'Academia',
    items: [
      {
        id: 'students',
        label: 'Alumnos',
        href: '/admin/alumnos',
        icon: Users,
        permission: { resource: 'students', action: 'read' },
      },
      {
        id: 'guardians',
        label: 'Apoderados',
        href: '/admin/apoderados',
        icon: Contact,
        permission: { resource: 'guardians', action: 'read' },
      },
      {
        id: 'groups',
        label: 'Grupos y horarios',
        href: '/admin/grupos',
        icon: ClipboardList,
        permission: { resource: 'groups', action: 'read' },
      },
      {
        id: 'fee-plans',
        label: 'Planes de cuota',
        href: '/admin/planes',
        icon: Tags,
        permission: { resource: 'groups', action: 'read' },
      },
      {
        id: 'billing',
        label: 'Cuotas y pagos',
        href: '/admin/pagos',
        icon: Wallet,
        permission: { resource: 'billing', action: 'read' },
      },
      {
        id: 'reports',
        label: 'Reportes',
        href: '/admin/reportes',
        icon: ChartColumn,
        permission: { resource: 'reports', action: 'read' },
      },
    ],
  },
  {
    id: 'admin',
    label: 'Administración',
    items: [
      {
        id: 'sites',
        label: 'Locales',
        href: '/admin/locales',
        icon: MapPin,
        permission: { resource: 'sites', action: 'read' },
      },
      {
        id: 'users',
        label: 'Usuarios',
        href: '/admin/usuarios',
        icon: UserCog,
        permission: { resource: 'users', action: 'read' },
      },
      {
        // F17: bulk load of the academy's Excel (B15, SYSTEM_ADMIN only)
        id: 'imports',
        label: 'Carga masiva',
        href: '/admin/carga-masiva',
        icon: FileSpreadsheet,
        permission: { resource: 'imports', action: 'write' },
      },
      {
        id: 'devices',
        label: 'Dispositivos',
        href: '/admin/dispositivos',
        icon: Smartphone,
        permission: { resource: 'devices', action: 'read' },
      },
      {
        id: 'emails',
        label: 'Correos',
        href: '/admin/correos',
        icon: Mail,
        permission: { resource: 'notifications', action: 'manage' },
      },
      {
        id: 'audit',
        label: 'Auditoría',
        href: '/admin/auditoria',
        icon: ScrollText,
        permission: { resource: 'audit', action: 'read' },
      },
      {
        // F24: who the retention job (B19) will anonymize; SYSTEM/GENERAL_ADMIN
        id: 'retention',
        label: 'Datos por anonimizar',
        href: '/admin/datos-por-anonimizar',
        icon: ShieldOff,
        permission: { resource: 'retention', action: 'read' },
      },
      {
        // F22: plan, students used, license and legal documents (B17); every staff role sees
        // the status, the details are for SYSTEM_ADMIN / GENERAL_ADMIN
        id: 'my-plan',
        label: 'Mi plan',
        href: '/admin/mi-plan',
        icon: CreditCard,
        permission: { resource: 'subscription', action: 'read' },
      },
    ],
  },
];

/** Sections and entries visible to a role (empty sections are dropped). */
export function adminNavFor(role: UserRole): AdminNavSection[] {
  return ADMIN_NAV.map((section) => ({
    ...section,
    items: section.items.filter((item) =>
      can(role, item.permission.resource, item.permission.action),
    ),
  })).filter((section) => section.items.length > 0);
}

/** `/admin` is active only on itself; deeper entries also match their sub-pages. */
export function isNavItemActive(pathname: string, href: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (href === '/admin') return path === '/admin';
  return path === href || path.startsWith(`${href}/`);
}
