'use client';

import { PLAN_CATALOG, TRIAL_DAYS, TRIAL_STUDENT_LIMIT } from '@alq/shared';
import { PRICING, SITE_PLANS } from '@/lib/plans';
import { type Bind, Section, SelectField } from './fields';

/** F32 · section 1 of `/registro`: free trial or hire now, plan and billing period. */
export function StartSection({ bind }: { bind: Bind }) {
  const { state: s, set } = bind;
  const planOptions = SITE_PLANS.map((p, i) => {
    const plan = PLAN_CATALOG[i]?.plan ?? 'BASIC';
    const tax = PRICING.includesTax ? '' : ' + IGV';
    return [
      plan,
      `${p.name} · ${p.students.toLowerCase()} · S/ ${p.monthly} al mes${tax}`,
    ] as const;
  });
  return (
    <Section n={1} title="¿Cómo quieres empezar?">
      <fieldset className="f full modes">
        <legend className="sr-only">Forma de empezar</legend>
        {(
          [
            [
              'TRIAL',
              `Prueba gratis de ${TRIAL_DAYS} días`,
              `Hasta ${TRIAL_STUDENT_LIMIT} alumnos, sin tarjeta. Al terminar eliges tu plan.`,
            ],
            ['PAID', 'Contratar ya', 'Te enviamos los datos de pago y activas tu licencia.'],
          ] as const
        ).map(([mode, title, text]) => {
          return (
            <label key={mode} className={s.startMode === mode ? 'mode on' : 'mode'}>
              <input
                type="radio"
                name="startMode"
                value={mode}
                checked={s.startMode === mode}
                onChange={() => set('startMode', mode)}
              />
              <span>
                <strong>{title}</strong>
                {text}
              </span>
            </label>
          );
        })}
      </fieldset>
      <SelectField
        bind={bind}
        k="plan"
        label={s.startMode === 'TRIAL' ? 'Plan que te interesa' : 'Plan'}
        options={planOptions}
        full={s.startMode === 'TRIAL'}
        hint={
          s.startMode === 'TRIAL'
            ? `La prueba siempre tiene el tope del plan Básico (${TRIAL_STUDENT_LIMIT} alumnos).`
            : undefined
        }
      />
      {s.startMode === 'PAID' ? (
        <SelectField
          bind={bind}
          k="period"
          label="Forma de pago"
          options={[
            ['', 'Elige'],
            ['MONTHLY', 'Mensual'],
            ['ANNUAL', `Anual (pagas ${PRICING.annualMonths} meses)`],
          ]}
        />
      ) : null}
    </Section>
  );
}
