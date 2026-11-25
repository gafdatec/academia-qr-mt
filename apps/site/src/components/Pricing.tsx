import { waLink } from '@/content/site';
import { PRICING, SITE_PLANS } from '@/lib/plans';

export function Pricing() {
  return (
    <section id="precios" className="section section-pricing" aria-labelledby="pricing-title">
      <div className="wrap">
        <div className="pricing-head">
          <h2 id="pricing-title">Un precio al mes según tus alumnos.</h2>
          <p className="section-lead">
            Todos los planes tienen todas las funciones, también varias sedes. Empiezas con{' '}
            {PRICING.trialDays} días gratis y, si pagas el año, pagas {PRICING.annualMonths} meses.
          </p>
        </div>
        <div className="plans">
          {SITE_PLANS.map((p) => (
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
              <p className="plan-note">{p.note}</p>
              <a
                className={`btn ${p.recommended ? 'btn-brand' : 'btn-ink'}`}
                href={waLink(
                  `Hola, quiero la prueba gratis de Acadexy con el plan ${p.name} (${p.students.toLowerCase()}).`,
                )}
                target="_blank"
                rel="noopener"
              >
                Probar el plan {p.name}
              </a>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
