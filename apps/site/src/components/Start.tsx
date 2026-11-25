import { START_STEPS, WA_DEMO, WA_TRIAL } from '@/content/site';

/** How a trial becomes a paid academy (B17: same installation, license activated in "Mi plan"). */
export function Start({ demo, trialDays }: { demo: string | null; trialDays: number }) {
  return (
    <section id="empezar" className="section section-start" aria-labelledby="start-title">
      <div className="wrap">
        <h2 id="start-title">Empieza gratis y sigue con los mismos datos.</h2>
        <ol className="start">
          {START_STEPS.map((s, i) => (
            <li key={s.title} className="start-step">
              <span className="start-num" aria-hidden="true">
                {i + 1}
              </span>
              <h3>{i === 2 ? `${s.title} ${trialDays} días` : s.title}</h3>
              <p>{s.text}</p>
            </li>
          ))}
        </ol>
        <div className="demo">
          <div>
            <h3>Mira el sistema por dentro</h3>
            <p>
              {demo
                ? 'Entra a la demo con datos de ejemplo: alumnos, grupos, cuotas y el escáner.'
                : 'Te mostramos el sistema en una videollamada con datos de ejemplo.'}
            </p>
          </div>
          <div className="demo-ctas">
            {demo ? (
              <a className="btn btn-ink" href={demo} target="_blank" rel="noopener">
                Abrir la demo
              </a>
            ) : (
              <a className="btn btn-ink" href={WA_DEMO} target="_blank" rel="noopener">
                Pedir una demostración
              </a>
            )}
            <a className="btn btn-brand" href={WA_TRIAL} target="_blank" rel="noopener">
              Pedir mi prueba gratis
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
