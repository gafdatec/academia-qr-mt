'use client';

import { useRef } from 'react';
import { REGISTER_PATH } from '@/content/site';
import { gsap, MOTION_OK, useGSAP } from '@/lib/gsap';
import { useLiveCatalog } from '@/lib/live-catalog';
import { CourtLines } from './CourtLines';
import { Logo } from './Logo';
import { Photo } from './Photo';

/** Sample arrivals (invented people) shown over the photo. */
const ARRIVALS = [
  { name: 'Valeria Ríos', group: 'Vóley Sub-14', time: '4:01 p. m.', who: 'su mamá' },
  { name: 'Diego Quispe', group: 'Natación Inicial', time: '4:02 p. m.', who: 'su papá' },
];

export function Hero({ trialDays, trialStudents }: { trialDays: number; trialStudents: number }) {
  // B30: the trial limit published by Gafda (Básico) replaces the built-in one once loaded.
  const live = useLiveCatalog();
  const students = live.catalogVersion === null ? trialStudents : live.trialStudentLimit;
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.set('[data-reveal]', { autoAlpha: 1 });
        // One orchestrated entrance (official skill gsap-timeline: labels, defaults, position).
        const tl = gsap.timeline({ defaults: { ease: 'power3.out', duration: 0.8 } });
        tl.addLabel('courts')
          .from('.court-lines path, .court-lines rect, .court-lines circle', {
            drawSVG: '0%',
            duration: 1.6,
            ease: 'power2.inOut',
            stagger: 0.05,
          })
          .addLabel('copy', 0.15)
          .from('.hero-title .line > span', { yPercent: 110, stagger: 0.09 }, 'copy')
          .from(
            '.hero-lead, .hero-ctas, .hero-note',
            { y: 16, autoAlpha: 0, duration: 0.6, stagger: 0.08 },
            'copy+=0.4',
          )
          .from(
            '.hero-photo',
            { clipPath: 'inset(12% 8% 12% 8% round 28px)', autoAlpha: 0, duration: 1.1 },
            'copy+=0.2',
          )
          .addLabel('arrivals', '-=0.2')
          .from(
            '.arrival',
            { x: 28, autoAlpha: 0, duration: 0.5, stagger: 0.55, ease: 'back.out(1.4)' },
            'arrivals',
          )
          .from(
            '.yellow-card',
            { y: 70, rotation: 22, autoAlpha: 0, duration: 0.7, ease: 'back.out(1.6)' },
            '+=0.3',
          );
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <section ref={root} className="hero" aria-labelledby="hero-title">
      <CourtLines />
      <div className="nav-bar">
        <header className="nav">
          <a href="/" className="nav-brand" aria-label="Acadexy, inicio">
            <Logo />
          </a>
          <nav aria-label="Principal">
            <ul className="nav-links">
              <li>
                <a href="#como-funciona">Cómo funciona</a>
              </li>
              <li>
                <a href="#deportes">Deportes</a>
              </li>
              <li>
                <a href="#precios">Precios</a>
              </li>
              <li>
                <a href="#preguntas">Preguntas</a>
              </li>
            </ul>
          </nav>
          <a className="btn btn-brand btn-sm" href={REGISTER_PATH}>
            Prueba gratis
          </a>
        </header>
      </div>

      <div className="hero-grid">
        <div className="hero-copy">
          <h1 id="hero-title" className="hero-title">
            <span className="line">
              <span data-reveal>La asistencia</span>
            </span>
            <span className="line">
              <span data-reveal>de tu academia,</span>
            </span>
            <span className="line">
              <span data-reveal>en un escaneo.</span>
            </span>
          </h1>
          <p className="hero-lead" data-reveal>
            Fútbol, vóley, natación, artes marciales o lo que enseñes: tus alumnos muestran su QR,
            el encargado lo escanea con el celular y los padres reciben un correo al instante. Si
            alguien debe la cuota, lo sabes en la entrada.
          </p>
          <div className="hero-ctas" data-reveal>
            <a className="btn btn-brand" href={REGISTER_PATH}>
              Empezar mi prueba de {trialDays} días
            </a>
            <a className="btn btn-ghost" href="#como-funciona">
              Ver cómo funciona
            </a>
          </div>
          <p className="hero-note" data-reveal>
            {trialDays} días gratis con hasta {students} alumnos, sin tarjeta y sin instalar
            aplicaciones.
          </p>
        </div>

        <figure className="hero-visual">
          <div className="hero-photo" data-reveal>
            <Photo
              id="entrada"
              shape="wide"
              priority
              sizes="(max-width: 960px) 100vw, 52vw"
              alt="Una encargada escanea con su celular el código QR que le muestra una alumna de vóley; detrás esperan niños de básquet, natación y karate"
            />
          </div>
          <ol className="arrivals" aria-label="Ejemplo de llegadas registradas">
            {ARRIVALS.map((a) => (
              <li key={a.name} className="arrival" data-reveal>
                <span className="arrival-check" aria-hidden="true">
                  ✓
                </span>
                <span className="arrival-body">
                  <strong>{a.name}</strong>
                  <span>
                    {a.group}, llegó {a.time}
                  </span>
                  <span className="arrival-mail">Correo enviado a {a.who}</span>
                </span>
              </li>
            ))}
          </ol>
          <p className="yellow-card" data-reveal>
            <strong>Mateo Huamán</strong>
            <span>Karate Infantil</span>
            <span className="yc-alert">Cuota de noviembre vencida</span>
          </p>
          <figcaption className="sr-only">
            Ejemplo de la pantalla del encargado al registrar llegadas.
          </figcaption>
        </figure>
      </div>
    </section>
  );
}
