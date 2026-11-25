import { FAQS, SITE, WA_DEMO } from '@/content/site';

export function Faq() {
  return (
    <section id="preguntas" className="section section-faq" aria-labelledby="faq-title">
      <div className="wrap split">
        <div className="split-intro">
          <h2 id="faq-title">Preguntas frecuentes</h2>
          <p>
            ¿Tienes otra duda? Escríbenos por{' '}
            <a href={WA_DEMO} target="_blank" rel="noopener">
              WhatsApp
            </a>{' '}
            o a <a href={`mailto:${SITE.email}`}>{SITE.email}</a>.
          </p>
        </div>
        <div className="faq">
          {FAQS.map((f) => (
            <details key={f.q}>
              <summary>{f.q}</summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
