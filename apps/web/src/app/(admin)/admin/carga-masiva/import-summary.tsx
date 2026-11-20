import type { ImportSummary } from '@alq/shared';
import { formatCount, formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';

type Mode = 'preview' | 'result';
type Tone = 'normal' | 'skip' | 'warn';
type Line = [label: string, value: number | string, tone?: Tone];

function Card({ title, lines }: { title: string; lines: Line[] }) {
  return (
    <section className="space-y-2 rounded-xl border border-line bg-surface p-4">
      <h3 className="font-bold text-heading">{title}</h3>
      <dl className="space-y-1 text-sm">
        {lines.map(([label, value, tone = 'normal']) => (
          <div key={label} className="flex items-baseline justify-between gap-3">
            <dt className="text-muted">{label}</dt>
            <dd
              className={cn(
                'font-semibold tabular-nums',
                tone === 'normal' && 'text-heading',
                tone === 'skip' && (value === 0 ? 'text-muted' : 'text-danger'),
                tone === 'warn' && (value === 0 ? 'text-muted' : 'text-warning'),
              )}
            >
              {typeof value === 'number' ? formatCount(value) : value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * F17 · what the file would load (preview) or loaded (result), by sheet of the template.
 * Counts only (B15 never returns personal data in the summary).
 */
export function ImportSummaryCards({ summary, mode }: { summary: ImportSummary; mode: Mode }) {
  const created = mode === 'preview' ? 'Nuevos (se crearán)' : 'Creados';
  const { students, guardians, groups, feePlans, sites } = summary;
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <Card
        title="Alumnos"
        lines={[
          ['Filas con datos', students.rows],
          [created, students.created],
          ['Ya registrados (se omiten)', students.existing],
          ['Con errores (no se cargan)', students.skipped, 'skip'],
          ['Matrículas', summary.enrollments],
        ]}
      />
      <Card
        title="Apoderados"
        lines={[
          ['Filas con datos', guardians.rows],
          [created, guardians.created],
          ['Ya registrados (se vinculan)', guardians.existing],
          ['No se cargan', guardians.skipped, 'skip'],
          ['Sin autorización de datos', guardians.consentPending, 'warn'],
        ]}
      />
      <Card
        title="Grupos"
        lines={[
          ['Filas con datos', groups.rows],
          [created, groups.created],
          ['Horarios nuevos', groups.schedules],
          ['Ya existen (se usan)', groups.existing],
          ['Con errores', groups.skipped, 'skip'],
        ]}
      />
      <Card
        title="Planes de cuota"
        lines={[
          ['Filas con datos', feePlans.rows],
          [created, feePlans.created],
          ['Ya existen (se usan)', feePlans.existing],
          ['Con errores', feePlans.skipped, 'skip'],
        ]}
      />
      {sites.rows > 0 ? (
        // Only when the sheet Locales was filled in (sites are matched from Alumnos anyway).
        <Card
          title="Locales"
          lines={[
            ['Filas con datos', sites.rows],
            ['Encontrados en el sistema', sites.matched],
            ['No encontrados o inactivos', sites.skipped, 'skip'],
          ]}
        />
      ) : null}
      <Card
        title="Deudas y uniformes"
        lines={[
          ['Alumnos con deuda anterior', summary.debts.count],
          ['Total de deuda anterior', formatMoney(summary.debts.amount)],
          ['Uniformes ya entregados', summary.uniformDeliveries],
        ]}
      />
    </div>
  );
}
