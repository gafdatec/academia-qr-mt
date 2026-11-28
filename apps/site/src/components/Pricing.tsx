'use client';

import { REGISTER_PATH } from '@/content/site';
import { longDate, useLiveCatalog } from '@/lib/live-catalog';
import { PRICING, sitePlansOf, soles, trialTextOf } from '@/lib/plans';

/**
 * F27 · plans of the site. B30: the static build shows the built-in catalog; the cards switch to
 * the prices and limits published by Gafda (`/api/catalogo`) once they load, with any scheduled
 * change shown below ("Desde el …").
 */
export function Pricing() {
  const live = useLiveCatalog();
  const plans = sitePlansOf(live.plans);
  return (
    <section id="precios" className="section section-pricing" aria-labelledby="pricing-title">
      <div className="wrap">
        <div className="pricing-head">
          <h2 id="pricing-title">Un precio al mes según tus alumnos.</h2>
          <p className="section-lead">
            Todos los planes tienen todas las funciones, también varias sedes. Empiezas con{' '}
            {trialTextOf(live.trialStudentLimit)}, sea cual sea el plan que elijas, y si pagas el
            año, pagas {PRICING.annualMonths} meses.
          </p>
        </div>
        <div className="plans">
          {plans.map((p) => (
            <article
              key={p.id}
              className={`plan${p.recommended ? ' plan-hl' : ''}`}
              aria-labelledby={`plan-${p.id}`}
            >
              {p.recommended && <p className="plan-badge">Recomendado</p>}
              <h3 id={`plan-${p.id}`}>{p.name}</h3>
              <p className="plan-students">{p.students}</p>
              <p className="plan-price">
                <span className="plan-cur">S/</span>
                <span className="plan-amount">{p.monthly}</span>
                <span className="plan-per">
                  al mes
                  <br />
                  {PRICING.taxNote}
                </span>
              </p>
              <p className="plan-year">
                Anual: S/ {p.annual} {PRICING.includesTax ? '' : '+ IGV'}
              </p>
              {live.scheduled
                .filter((c) => c.plan.toLowerCase() === p.id)
                .map((c) => (
                  <p key={`${c.period}-${c.validFrom}`} className="plan-year">
                    Desde el {longDate(c.validFrom)}: S/ {soles(c.price)}{' '}
                    {c.period === 'MONTHLY' ? 'al mes' : 'al año'}
                    {PRICING.includesTax ? '' : ' + IGV'}
                  </p>
                ))}
              <p className="plan-note">{p.note}</p>
              <a
                className={`btn ${p.recommended ? 'btn-brand' : 'btn-ink'}`}
                href={`${REGISTER_PATH}?plan=${p.id}`}
              >
                Elegir el plan {p.name}
              </a>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
