import { Families } from '@/components/Families';
import { Faq } from '@/components/Faq';
import { Footer } from '@/components/Footer';
import { Hero } from '@/components/Hero';
import { Payments } from '@/components/Payments';
import { Pricing } from '@/components/Pricing';
import { Sports } from '@/components/Sports';
import { Start } from '@/components/Start';
import { UseSteps } from '@/components/UseSteps';
import { FEATURES } from '@/content/site';
import { PRICING } from '@/lib/plans';
import { demoUrl } from '@/lib/seo';

export default function Home() {
  return (
    <>
      <Hero trialDays={PRICING.trialDays} trialStudents={PRICING.trialStudents} />
      <main id="contenido">
        <section id="como-funciona" className="section" aria-labelledby="steps-title">
          <div className="wrap split">
            <div className="split-intro">
              <h2 id="steps-title">Tres pasos y la entrada deja de ser un cuaderno.</h2>
              <p>
                Olvídate de pasar lista en papel y de sumar asistencias a fin de mes. Cada llegada
                queda registrada con la hora exacta y la sede, lista para revisar.
              </p>
            </div>
            <UseSteps />
          </div>
        </section>
        <Sports />
        <Payments />
        <Families />
        <section className="section" aria-labelledby="features-title">
          <div className="wrap">
            <h2 id="features-title" className="features-title">
              Pensado para el día a día de una academia.
            </h2>
            <dl className="features">
              {FEATURES.map((f) => (
                <div key={f.title} className="feature">
                  <dt>{f.title}</dt>
                  <dd>{f.text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
        <Pricing />
        <Start demo={demoUrl()} trialDays={PRICING.trialDays} />
        <Faq />
      </main>
      <Footer year={new Date().getFullYear()} />
    </>
  );
}
