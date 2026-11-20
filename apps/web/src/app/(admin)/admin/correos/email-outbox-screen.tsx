'use client';

import {
  can,
  EMAIL_STATUSES,
  EMAIL_TEMPLATES,
  type EmailOutboxItemDto,
  type EmailStatusName,
  type EmailTemplateName,
  type SiteDto,
} from '@alq/shared';
import { ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Pagination } from '@/components/pagination';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { useSession } from '@/lib/auth/session-context';
import {
  canRetryEmail,
  useEmailOutboxList,
  useEmailStats,
  useRetryEmail,
} from '@/lib/email-outbox/email-outbox-api';
import { STATUS_LABELS, TEMPLATE_LABELS } from '@/lib/email-outbox/labels';
import { formatCount } from '@/lib/format';
import {
  dateParam,
  enumParam,
  idParam,
  useClampPage,
  useListParams,
} from '@/lib/layout/list-params';
import { usePageSize } from '@/lib/layout/page-size';
import { useSiteOptions } from '@/lib/sites/sites-api';
import { EmailRow } from './email-row';
import { StatsPanel } from './email-stats';

/** F19 · filters and page in the URL (the recipient's address never is). */
const LIST = {
  status: enumParam<EmailStatusName | 'ALL'>('estado', ['ALL', ...EMAIL_STATUSES], 'ALL'),
  template: enumParam<EmailTemplateName | 'ALL'>('tipo', ['ALL', ...EMAIL_TEMPLATES], 'ALL'),
  siteId: idParam('local', null),
  from: dateParam('desde'),
  to: dateParam('hasta'),
};

/**
 * `/admin/correos`: support view of the email outbox (B11 `/email-outbox`). SYSTEM_ADMIN only
 * (`notifications.manage`): the sidebar hides it for the others and the API answers 403.
 */
export function EmailOutboxScreen() {
  const me = useSession();
  if (!can(me.role, 'notifications', 'manage')) {
    return (
      <div className="mx-auto max-w-lg space-y-3 rounded-xl border border-line bg-surface p-8 text-center">
        <ShieldAlert aria-hidden="true" className="mx-auto size-10 text-accent" />
        <h1 className="text-xl font-bold text-heading">Sin acceso</h1>
        <p className="text-muted">Solo el administrador del sistema revisa los correos enviados.</p>
      </div>
    );
  }
  return <EmailOutbox />;
}

function EmailOutbox() {
  const params = useListParams(LIST);
  const { status, template, siteId, from, to } = params.values;
  const { page, setPage } = params;
  const [pageSize, setPageSize] = usePageSize();
  const [retrying, setRetrying] = useState<EmailOutboxItemDto | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Only real dates reach the URL; a reversed range is ignored until fixed.
  const okFrom = from;
  const okTo = to && (!okFrom || to >= okFrom) ? to : '';
  const stats = useEmailStats();
  const list = useEmailOutboxList({
    status,
    template,
    siteId,
    from: okFrom,
    to: okTo,
    page,
    pageSize,
  });
  useClampPage(page, list.data?.total, pageSize, setPage);
  const sites = useSiteOptions();
  const retry = useRetryEmail();
  const siteName = (id: string | null) =>
    id ? (sites.data?.find((s) => s.id === id)?.name ?? null) : null;

  const showFailed = () => params.set({ status: 'FAILED' });

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-heading sm:text-3xl">Correos</h1>
        <p className="text-muted">
          Correos que envía el sistema: cuántos salieron hoy y en el mes, y los que fallaron.
        </p>
      </header>

      <StatsPanel stats={stats} onShowFailed={showFailed} />

      {notice ? (
        <Alert tone="success">
          <p>{notice}</p>
        </Alert>
      ) : null}

      <section className="space-y-3" aria-label="Lista de correos">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="outbox-status">Estado</Label>
            <Select
              id="outbox-status"
              className="w-auto"
              value={status}
              onChange={(e) => params.set({ status: e.target.value as EmailStatusName | 'ALL' })}
            >
              <option value="ALL">Todos</option>
              {EMAIL_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="outbox-template">Tipo de correo</Label>
            <Select
              id="outbox-template"
              className="w-auto"
              value={template}
              onChange={(e) =>
                params.set({ template: e.target.value as EmailTemplateName | 'ALL' })
              }
            >
              <option value="ALL">Todos</option>
              {EMAIL_TEMPLATES.map((t) => (
                <option key={t} value={t}>
                  {TEMPLATE_LABELS[t]}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="outbox-site">Local</Label>
            <Select
              id="outbox-site"
              className="w-auto"
              value={siteId ?? ''}
              onChange={(e) => params.set({ siteId: e.target.value || null })}
            >
              <option value="">Todos los locales</option>
              {(sites.data ?? []).map((s: SiteDto) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="outbox-from">Desde</Label>
            <Input
              id="outbox-from"
              type="date"
              value={from}
              onChange={(e) => params.set({ from: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="outbox-to">Hasta</Label>
            <Input
              id="outbox-to"
              type="date"
              value={to}
              min={okFrom || undefined}
              onChange={(e) => params.set({ to: e.target.value })}
            />
          </div>
        </div>

        {list.isPending ? (
          <div className="flex justify-center py-10 text-heading">
            <Spinner className="size-8" label="Cargando correos" />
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
            No hay correos con esos filtros.
          </p>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-muted">
              {formatCount(list.data.total)} {list.data.total === 1 ? 'correo' : 'correos'}
            </p>
            <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
              {list.data.items.map((item) => (
                <EmailRow
                  key={item.id}
                  item={item}
                  siteName={siteName(item.siteId)}
                  retryable={canRetryEmail(item, stats.data?.enabledTemplates)}
                  onRetry={() => {
                    retry.reset();
                    setNotice(null);
                    setRetrying(item);
                  }}
                />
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
      </section>

      <ConfirmDialog
        open={retrying !== null}
        onOpenChange={(open) => {
          if (!open) setRetrying(null);
        }}
        title="Reintentar el envío"
        confirmLabel="Reintentar"
        pending={retry.isPending}
        error={retry.error}
        onConfirm={() => {
          if (!retrying) return;
          retry.mutate(retrying.id, {
            onSuccess: () => {
              setRetrying(null);
              setNotice('El correo volvió a la cola de envío. Se enviará en unos segundos.');
            },
          });
        }}
      >
        {retrying ? (
          <p>
            El correo «{retrying.subject}» para {retrying.toEmail} vuelve a la cola y se intenta
            enviar de nuevo (hasta {retrying.maxAttempts} intentos). La acción queda registrada en
            la auditoría.
          </p>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
