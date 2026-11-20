'use client';

import { AUDIT_ACTIONS, type AuditActionName, type SiteDto } from '@alq/shared';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { ACTION_LABELS, ENTITY_LABELS } from '@/lib/audit/labels';

export interface AuditFilterValues {
  action: AuditActionName | 'ALL';
  entity: string;
  siteId: string | null;
  from: string;
  to: string;
}

/** Action, entity, site and Lima dates. Every option comes from a fixed list (no free text). */
export function AuditFilters({
  values,
  sites,
  okFrom,
  onChange,
}: {
  values: AuditFilterValues;
  sites: SiteDto[];
  okFrom: string;
  onChange: (patch: Partial<AuditFilterValues>) => void;
}) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="space-y-1">
        <Label htmlFor="audit-action">Acción</Label>
        <Select
          id="audit-action"
          className="w-auto"
          value={values.action}
          onChange={(e) => onChange({ action: e.target.value as AuditActionName | 'ALL' })}
        >
          <option value="ALL">Todas</option>
          {AUDIT_ACTIONS.map((a) => (
            <option key={a} value={a}>
              {ACTION_LABELS[a]}
            </option>
          ))}
        </Select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="audit-entity">Sobre</Label>
        <Select
          id="audit-entity"
          className="w-auto"
          value={values.entity}
          onChange={(e) => onChange({ entity: e.target.value })}
        >
          <option value="ALL">Todo</option>
          {Object.entries(ENTITY_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="audit-site">Local</Label>
        <Select
          id="audit-site"
          className="w-auto"
          value={values.siteId ?? ''}
          onChange={(e) => onChange({ siteId: e.target.value || null })}
        >
          <option value="">Todos (incluye acciones sin local)</option>
          {sites.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="audit-from">Desde</Label>
        <Input
          id="audit-from"
          type="date"
          value={values.from}
          onChange={(e) => onChange({ from: e.target.value })}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="audit-to">Hasta</Label>
        <Input
          id="audit-to"
          type="date"
          value={values.to}
          min={okFrom || undefined}
          onChange={(e) => onChange({ to: e.target.value })}
        />
      </div>
    </div>
  );
}
