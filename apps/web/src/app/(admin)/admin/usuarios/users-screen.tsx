'use client';

import {
  can,
  type StaffRole,
  USER_ROLES,
  type UserDto,
  type UserRole,
  type UserStatusName,
} from '@alq/shared';
import { Plus, Search, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { Pagination } from '@/components/pagination';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { ROLE_LABELS } from '@/lib/auth/routes';
import { useSession } from '@/lib/auth/session-context';
import {
  enumParam,
  flagParam,
  idParam,
  useClampPage,
  useListParams,
  useSessionText,
} from '@/lib/layout/list-params';
import { usePageSize } from '@/lib/layout/page-size';
import { useSiteOptions } from '@/lib/sites/sites-api';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { isStaffRole } from '@/lib/users/user-form';
import { useUsersList } from '@/lib/users/users-api';
import { FamilyStatusDialog } from './family-status-dialog';
import { type PendingAction, UserActionDialogs } from './user-action-dialogs';
import { UserFormDialog } from './user-form-dialog';
import { type UserAction, UserRow } from './user-row';

const STATUS_OPTIONS: readonly { value: UserStatusName | 'ALL'; label: string }[] = [
  { value: 'ALL', label: 'Todos los estados' },
  { value: 'ACTIVE', label: 'Activos' },
  { value: 'INACTIVE', label: 'Inactivos' },
  { value: 'LOCKED', label: 'Bloqueados' },
];

/** Users (B5). SYSTEM_ADMIN only: the sidebar hides it for others and the API answers 403. */
export function UsersScreen() {
  const me = useSession();
  const allowed = can(me.role, 'users', 'read');
  if (!allowed) {
    return (
      <div className="mx-auto max-w-lg space-y-3 rounded-xl border border-line bg-surface p-8 text-center">
        <ShieldAlert aria-hidden="true" className="mx-auto size-10 text-accent" />
        <h1 className="text-xl font-bold text-heading">Sin acceso</h1>
        <p className="text-muted">Solo el administrador del sistema gestiona los usuarios.</p>
      </div>
    );
  }
  return <UsersManager meId={me.id} />;
}

/** F19 · page and filters in the URL; the search text (names, emails) stays in this tab. */
const LIST = {
  role: enumParam<UserRole | 'ALL'>('rol', ['ALL', ...USER_ROLES], 'ALL'),
  status: enumParam(
    'estado',
    STATUS_OPTIONS.map((o) => o.value),
    'ALL',
  ),
  siteId: idParam('local', null),
  includeDeleted: flagParam('eliminados'),
};

function UsersManager({ meId }: { meId: string }) {
  const [q, setQ] = useSessionText('usuarios');
  const params = useListParams(LIST);
  const { role, status, siteId, includeDeleted } = params.values;
  const { page, setPage } = params;
  const [pageSize, setPageSize] = usePageSize();
  const search = useDebouncedValue(q, 300);
  const list = useUsersList({
    q: search,
    role,
    status,
    siteId,
    includeDeleted,
    page,
    pageSize,
  });
  useClampPage(page, list.data?.total, pageSize, setPage);
  const sites = useSiteOptions();

  const [editing, setEditing] = useState<(UserDto & { role: StaffRole }) | 'new' | null>(null);
  const [family, setFamily] = useState<UserDto | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const done = (message: string) => {
    setNotice(message);
    setEditing(null);
    setFamily(null);
    setPending(null);
  };
  const onAction = (action: UserAction, user: UserDto) => {
    setNotice(null);
    if (action !== 'edit') setPending({ kind: action, user });
    else if (isStaffRole(user.role)) setEditing({ ...user, role: user.role });
    else setFamily(user);
  };

  return (
    <div className="space-y-5">
      <header data-tour="page-header" className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-heading sm:text-3xl">Usuarios</h1>
          <p className="text-muted">Cuentas del personal y acceso al portal de las familias.</p>
        </div>
        <Button
          data-tour="page-action"
          onClick={() => {
            setNotice(null);
            setEditing('new');
          }}
        >
          <Plus aria-hidden="true" />
          Nuevo usuario
        </Button>
      </header>

      {notice ? <Alert tone="success">{notice}</Alert> : null}

      <div
        data-tour="page-filters"
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-[minmax(18rem,1.5fr)_repeat(3,minmax(0,1fr))]"
      >
        <div className="relative sm:col-span-2 lg:col-span-1">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
          />
          <Input
            type="search"
            aria-label="Buscar usuario por nombre o correo"
            placeholder="Nombre o correo"
            value={q}
            maxLength={80}
            onChange={(event) => {
              setQ(event.target.value);
              params.resetPage();
            }}
            className="pl-9"
          />
        </div>
        <Select
          aria-label="Filtrar por rol"
          value={role}
          onChange={(event) => params.set({ role: event.target.value as UserRole | 'ALL' })}
        >
          <option value="ALL">Todos los roles</option>
          {USER_ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Filtrar por estado"
          value={status}
          onChange={(event) => params.set({ status: event.target.value as UserStatusName | 'ALL' })}
        >
          {STATUS_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Filtrar por local"
          value={siteId ?? ''}
          onChange={(event) => params.set({ siteId: event.target.value || null })}
        >
          <option value="">Todos los locales</option>
          {(sites.data ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.code} · {s.name}
            </option>
          ))}
        </Select>
      </div>
      <Checkbox
        label="Ver eliminados"
        checked={includeDeleted}
        onChange={(event) => params.set({ includeDeleted: event.target.checked })}
      />

      {list.isPending ? (
        <div className="flex justify-center py-10 text-heading">
          <Spinner className="size-8" label="Cargando usuarios" />
        </div>
      ) : list.isError ? (
        <Alert tone="error">
          <p>{errorMessage(list.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => list.refetch()}>
            Reintentar
          </Button>
        </Alert>
      ) : list.data.items.length === 0 ? (
        <p className="rounded-xl border border-line bg-surface p-8 text-center text-muted">
          Ningún usuario coincide con los filtros.
        </p>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted" aria-live="polite">
            {list.data.total === 1 ? '1 usuario' : `${list.data.total} usuarios`}
          </p>
          <ul
            data-tour="page-list"
            className="divide-y divide-line rounded-xl border border-line bg-surface"
          >
            {list.data.items.map((user) => (
              <li key={user.id}>
                <UserRow user={user} self={user.id === meId} onAction={onAction} />
              </li>
            ))}
          </ul>
          <Pagination
            page={page}
            pageSize={pageSize}
            total={list.data.total}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              params.resetPage();
            }}
          />
        </div>
      )}

      <UserFormDialog
        target={editing}
        meId={meId}
        onClose={() => setEditing(null)}
        onSaved={done}
      />
      <FamilyStatusDialog user={family} onClose={() => setFamily(null)} onSaved={done} />
      <UserActionDialogs action={pending} onClose={() => setPending(null)} onDone={done} />
    </div>
  );
}
