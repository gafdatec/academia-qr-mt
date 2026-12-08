'use client';

import { useRef } from 'react';
import { REGISTER_PATH } from '@/content/site';
import {
  founderPriceOf,
  foundersSlotsText,
  foundersTakenShare,
  foundersTerms,
} from '@/lib/founders';
import { gsap, MOTION_OK, useGSAP } from '@/lib/gsap';
import { longDate, useLiveCatalog } from '@/lib/live-catalog';
import { PRICING, sitePlansOf, soles, trialTextOf } from '@/lib/plans';

/**
 * F27 · plans of the site. B30: the static build shows the built-in catalog; the cards switch to
 * the prices and limits published by Gafda (`/api/catalogo`) once they load, with any scheduled
 * change shown below ("Desde el …"). F37: while the signed catalog brings the "Academias
 * Fundadoras" offer, each card shows the regular price crossed out next to the founders price and
 * a banner counts the REAL slots left (never a number written here). The banner gets a GSAP
 * entrance, a drawn strike-through and a shine; with reduced motion everything is static.
 */
export function Pricing() {
  const live = useLiveCatalog();
  const plans = sitePlansOf(live.plans);
  const offer = live.offer;
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      if (!offer) return;
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        const tl = gsap.timeline({
          scrollTrigger: { trigger: '.founders', start: 'top 85%', once: true },
        });
        tl.from('.founders', { y: 28, autoAlpha: 0, duration: 0.6, ease: 'power3.out' })
          .from(
            '.founders-fill',
            { scaleX: 0, duration: 1.2, ease: 'power2.out', transformOrigin: 'left center' },
            '-=0.2',
          )
          .from('.founders-slots', { scale: 1.35, duration: 0.6, ease: 'back.out(3)' }, '<')
          .from(
            '.plan-strike',
            { scaleX: 0, duration: 0.45, ease: 'power2.inOut', stagger: 0.12 },
            '-=0.7',
          )
          .from(
            '.plan-founder .plan-amount',
            { yPercent: 35, autoAlpha: 0, duration: 0.5, ease: 'back.out(2.2)', stagger: 0.12 },
            '<0.2',
          );
        gsap.fromTo(
          '.founders-shine',
          { xPercent: -120 },
          {
            xPercent: 320,
            duration: 1.3,
            ease: 'power2.inOut',
            repeat: -1,
            repeatDelay: 2.8,
            delay: 1.4,
          },
        );
        gsap.to('.founders-ping', {
          scale: 2.4,
          autoAlpha: 0,
          duration: 1.3,
          ease: 'power1.out',
          repeat: -1,
        });
      });
      return () => mm.revert();
    },
    { scope: root, dependencies: [offer], revertOnUpdate: true },
  );

  return (
    <section
      ref={root}
      id="precios"
      className="section section-pricing"
      aria-labelledby="pricing-title"
    >
      <div className="wrap">
        <div className="pricing-head">
          <h2 id="pricing-title">Un precio al mes según tus alumnos.</h2>
          <p className="section-lead">
            Todos los planes tienen todas las funciones, también varias sedes. Empiezas con{' '}
            {trialTextOf(live.trialStudentLimit)}, sea cual sea el plan que elijas, y si pagas el
            año, pagas {PRICING.annualMonths} meses.
          </p>
          <p className="pricing-tax">{PRICING.taxLead}</p>
        </div>
        {offer && (
          <aside className="founders" aria-labelledby="founders-title">
            <p id="founders-title" className="founders-badge">
              <span className="founders-dot" aria-hidden="true">
                <span className="founders-ping" />
              </span>
              Precio {offer.label}
              <span className="founders-shine" aria-hidden="true" />
            </p>
            <p className="founders-terms">{foundersTerms(offer)}</p>
            <div className="founders-count">
              <p className="founders-slots">{foundersSlotsText(offer)}</p>
              <div
                className="founders-bar"
                role="progressbar"
                aria-label="Cupos de Academias Fundadoras tomados"
                aria-valuemin={0}
                aria-valuemax={offer.slots}
                aria-valuenow={offer.taken}
              >
                <span
                  className="founders-fill"
                  style={{ width: `${foundersTakenShare(offer) * 100}%` }}
                />
              </div>
            </div>
          </aside>
        )}
        <div className="plans">
          {plans.map((p) => {
            const fp = founderPriceOf(offer, p);
            return (
              <article
                key={p.id}
                className={`plan${p.recommended ? ' plan-hl' : ''}`}
                aria-labelledby={`plan-${p.id}`}
              >
                {p.recommended && <p className="plan-badge">Recomendado</p>}
                <h3 id={`plan-${p.id}`}>{p.name}</h3>
                <p className="plan-students">{p.students}</p>
                {fp && (
                  <p className="plan-regular">
                    Precio regular{' '}
                    <s className="plan-was">
                      S/ {p.monthly}
                      <span className="plan-strike" aria-hidden="true" />
                    </s>{' '}
                    al mes
                  </p>
                )}
                <p className={`plan-price${fp ? ' plan-founder' : ''}`}>
                  <span className="plan-cur">S/</span>
                  <span className="plan-amount">{fp ? fp.monthly : p.monthly}</span>
                  <span className="plan-per">
                    al mes
                    <br />
                    {PRICING.taxNote}
                  </span>
                </p>
                {fp ? (
                  <p className="plan-year">
                    Anual: S/ {fp.annual} (regular S/ {p.annual})
                  </p>
                ) : (
                  <p className="plan-year">
                    Anual: S/ {p.annual} {PRICING.includesTax ? '' : '+ IGV'}
                  </p>
                )}
                {live.scheduled
                  .filter((c) => c.plan.toLowerCase() === p.id)
                  .map((c) => (
                    <p key={`${c.period}-${c.validFrom}`} className="plan-year">
                      Desde el {longDate(c.validFrom)}: S/ {soles(c.price)}{' '}
                      {c.period === 'MONTHLY' ? 'al mes' : 'al año'}
                      {PRICING.includesTax ? '' : ' + IGV'}
                      {fp ? ' (precio regular)' : ''}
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
            );
          })}
        </div>
      </div>
    </section>
  );
}
