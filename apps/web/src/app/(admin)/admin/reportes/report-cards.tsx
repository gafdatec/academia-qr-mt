'use client';

import { PAYMENT_METHODS, type PaymentMethodName } from '@alq/shared';
import { CalendarCheck, CircleAlert, Users, Wallet } from 'lucide-react';
import { useState } from 'react';
import { FilterChips } from '@/components/filter-chips';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { METHOD_LABELS } from '@/lib/billing/labels';
import {
  ATTENDANCE_REPORT_MAX_DAYS,
  defaultRange,
  PAYMENTS_REPORT_MAX_DAYS,
  rangeError,
} from '@/lib/reports/report-filters';
import { ReportCard } from './report-card';
import { DateRangeFields, GroupSelect, OFFLINE_HINT, useCardDownload } from './report-fields';

const STATUS_OPTIONS = [
  { value: 'active', label: 'Solo activos' },
  { value: 'all', label: 'Todos' },
] as const;
const VIEW_OPTIONS = [
  { value: 'detail', label: 'Detalle por día' },
  { value: 'summary', label: 'Resumen por alumno' },
] as const;

/** Student roster (replaces the academy's Excel): one row per current enrollment. */
export function StudentsReportCard({ today }: { today: string }) {
  const [status, setStatus] = useState<'active' | 'all'>('active');
  const [groupId, setGroupId] = useState<string | null>(null);
  const dl = useCardDownload(today);
  return (
    <ReportCard
      icon={Users}
      title="Padrón de alumnos"
      description="Datos del alumno, DNI, grupo y horario, apoderado principal y su celular, plan, cuota y estado de pago."
      blocked={dl.online ? null : OFFLINE_HINT}
      pending={dl.pending}
      error={dl.error}
      savedAs={dl.savedAs}
      onDownload={(format) => dl.download({ report: 'students', status, groupId }, format)}
    >
      <div className="space-y-1">
        <span className="block text-sm font-semibold text-ink">Alumnos</span>
        <FilterChips
          legend="Alumnos"
          options={STATUS_OPTIONS}
          value={status}
          onChange={setStatus}
        />
      </div>
      <GroupSelect id="report-students-group" value={groupId} onChange={setGroupId} />
    </ReportCard>
  );
}

/** Attendance: one row per record, or per student with expected classes and %. */
export function AttendanceReportCard({ today }: { today: string }) {
  const [range, setRange] = useState(() => defaultRange(today));
  const [view, setView] = useState<'detail' | 'summary'>('detail');
  const [groupId, setGroupId] = useState<string | null>(null);
  const dl = useCardDownload(today);
  const invalid = rangeError(range.from, range.to, ATTENDANCE_REPORT_MAX_DAYS);
  return (
    <ReportCard
      icon={CalendarCheck}
      title="Asistencia"
      description={`Detalle de cada asistencia o resumen por alumno con clases esperadas y porcentaje. Hasta ${ATTENDANCE_REPORT_MAX_DAYS} días por descarga.`}
      blocked={dl.online ? invalid : OFFLINE_HINT}
      pending={dl.pending}
      error={dl.error}
      savedAs={dl.savedAs}
      onDownload={(format) =>
        dl.download({ report: 'attendance', ...range, view, groupId }, format)
      }
    >
      <div className="space-y-1">
        <span className="block text-sm font-semibold text-ink">Vista</span>
        <FilterChips legend="Vista" options={VIEW_OPTIONS} value={view} onChange={setView} />
      </div>
      <DateRangeFields
        idPrefix="report-attendance"
        from={range.from}
        to={range.to}
        today={today}
        onChange={setRange}
      />
      <GroupSelect id="report-attendance-group" value={groupId} onChange={setGroupId} />
    </ReportCard>
  );
}

/** Cash received: valid payments in the range (voided ones optional, never added). */
export function PaymentsReportCard({ today }: { today: string }) {
  const [range, setRange] = useState(() => defaultRange(today));
  const [method, setMethod] = useState<PaymentMethodName | 'ALL'>('ALL');
  const [includeVoided, setIncludeVoided] = useState(false);
  const dl = useCardDownload(today);
  const invalid = rangeError(range.from, range.to, PAYMENTS_REPORT_MAX_DAYS);
  return (
    <ReportCard
      icon={Wallet}
      title="Pagos recibidos"
      description={`Caja del periodo: recibo, alumno, método y monto. El Excel trae una hoja "Resumen" con el total por método. Hasta ${PAYMENTS_REPORT_MAX_DAYS} días por descarga.`}
      blocked={dl.online ? invalid : OFFLINE_HINT}
      pending={dl.pending}
      error={dl.error}
      savedAs={dl.savedAs}
      onDownload={(format) =>
        dl.download({ report: 'payments', ...range, method, includeVoided }, format)
      }
    >
      <DateRangeFields
        idPrefix="report-payments"
        from={range.from}
        to={range.to}
        today={today}
        onChange={setRange}
      />
      <div className="space-y-1">
        <Label htmlFor="report-payments-method">Método</Label>
        <Select
          id="report-payments-method"
          className="w-auto"
          value={method}
          onChange={(e) => setMethod(e.target.value as PaymentMethodName | 'ALL')}
        >
          <option value="ALL">Todos</option>
          {PAYMENT_METHODS.map((m) => (
            <option key={m} value={m}>
              {METHOD_LABELS[m]}
            </option>
          ))}
        </Select>
      </div>
      <Checkbox
        label="Incluir pagos anulados"
        hint="Se listan aparte y nunca se suman."
        checked={includeVoided}
        onChange={(e) => setIncludeVoided(e.target.checked)}
      />
    </ReportCard>
  );
}

/** Overdue list as of today (grace of each site), oldest debt first. */
export function OverdueReportCard({ today }: { today: string }) {
  const dl = useCardDownload(today);
  return (
    <ReportCard
      icon={CircleAlert}
      title="Morosidad"
      description="Alumnos con cuotas vencidas al día de hoy (después de los días de gracia del local): monto, cuotas y días de atraso, con el celular del apoderado."
      blocked={dl.online ? null : OFFLINE_HINT}
      pending={dl.pending}
      error={dl.error}
      savedAs={dl.savedAs}
      onDownload={(format) => dl.download({ report: 'overdue' }, format)}
    />
  );
}
