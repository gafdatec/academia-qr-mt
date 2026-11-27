'use client';

import { BRAND, PRODUCT } from '@alq/shared';
import { useRef } from 'react';
import { gsap, useGSAP } from '@/lib/onboarding/gsap';
import { Wordmark } from './wordmark';

/**
 * F31 · decorative side panel of the account screens (decision 59). White-label: the academy
 * colors (brand tokens), its wordmark and floating cards that show what the system does, with
 * invented people and the generic sports photos of the Acadexy site (`public/login/`). No prices
 * and no sales copy: every academy shows this panel to its own staff and families.
 */

/** Media query of the motion: desktop panel only, and only when the visitor allows motion. */
export const SHOWCASE_MOTION = '(min-width: 1024px) and (prefers-reduced-motion: no-preference)';

const CARD =
  'rounded-2xl border border-white/20 bg-surface/95 text-ink shadow-2xl shadow-black/30 backdrop-blur';

function Photo({ src, className }: { src: string; className: string }) {
  return (
    // biome-ignore lint/performance/noImgElement: decorative local file inside a hidden-on-mobile panel; lazy so phones never download it
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      className={`h-full w-full rounded-2xl object-cover ${className}`}
    />
  );
}

export function AuthShowcase() {
  const root = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(SHOWCASE_MOTION, () => {
        const cards = gsap.utils.toArray<HTMLElement>('[data-float]');
        const entrance = gsap.fromTo(
          cards,
          { autoAlpha: 0, y: 36, scale: 0.94 },
          {
            autoAlpha: 1,
            y: 0,
            scale: 1,
            duration: 0.6,
            ease: 'power3.out',
            stagger: 0.08,
          },
        );
        // Idle float: each card on its own rhythm, after the entrance.
        const floats = cards.map((card, i) =>
          gsap.to(card, {
            y: i % 2 === 0 ? -8 : 8,
            rotation: i % 2 === 0 ? '+=0.8' : '-=0.8',
            duration: 3.2 + i * 0.45,
            ease: 'sine.inOut',
            yoyo: true,
            repeat: -1,
            delay: 0.9 + i * 0.15,
          }),
        );
        const tweens = [entrance, ...floats];
        const onVisibility = () => {
          for (const t of tweens) {
            if (document.hidden) t.pause();
            else t.resume();
          }
        };
        document.addEventListener('visibilitychange', onVisibility);

        // Pointer parallax on the layers (mouse and pen only, never touch).
        const el = root.current;
        const layers = gsap.utils.toArray<HTMLElement>('[data-depth]').map((layer) => ({
          depth: Number(layer.dataset.depth),
          x: gsap.quickTo(layer, 'x', { duration: 0.8, ease: 'power3.out' }),
          y: gsap.quickTo(layer, 'y', { duration: 0.8, ease: 'power3.out' }),
        }));
        const onMove = (e: PointerEvent) => {
          if (!el || e.pointerType === 'touch') return;
          const box = el.getBoundingClientRect();
          const dx = (e.clientX - box.left) / box.width - 0.5;
          const dy = (e.clientY - box.top) / box.height - 0.5;
          for (const l of layers) {
            l.x(dx * 24 * l.depth);
            l.y(dy * 24 * l.depth);
          }
        };
        el?.addEventListener('pointermove', onMove);
        return () => {
          document.removeEventListener('visibilitychange', onVisibility);
          el?.removeEventListener('pointermove', onMove);
        };
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <div ref={root} className="relative flex flex-1 flex-col px-10 py-10 xl:px-14">
      <Wordmark inverse className="text-3xl" />
      <p className="mt-5 max-w-sm text-base text-brand-100">
        Asistencia con QR, horarios y pagos de los alumnos de {BRAND.shortName}.
      </p>

      {/* Card board: fixed-size stage so the cards never push the layout. */}
      <div className="flex flex-1 items-center py-5">
        <div className="relative mx-auto h-[30rem] w-full max-w-[32rem] flex-none">
          <div data-depth="0.5" className="absolute top-0 left-0 h-48 w-72">
            <div data-float className="h-full -rotate-3 motion-safe:lg:invisible">
              <Photo src="/login/entrada-720.webp" className="border-4 border-white/80" />
            </div>
          </div>

          <div data-depth="1.2" className="absolute top-[10.5rem] left-32 w-[17rem]">
            <div data-float className={`${CARD} flex gap-3 p-4 motion-safe:lg:invisible`}>
              <span className="grid size-9 flex-none place-items-center rounded-full bg-success-solid font-bold text-white">
                ✓
              </span>
              <span className="text-sm leading-snug">
                <strong className="block text-heading">Valeria Ríos</strong>
                Vóley Sub-14
                <span className="block">Llegó a las 4:01 p. m.</span>
              </span>
            </div>
          </div>

          <div data-depth="0.8" className="absolute top-6 right-0 w-48">
            <div data-float className={`${CARD} p-4 motion-safe:lg:invisible`}>
              <span className="text-xs font-semibold tracking-wide text-muted uppercase">
                Asistencia de hoy
              </span>
              <span className="mt-1 block text-3xl font-extrabold text-heading">86 %</span>
              <span className="mt-2 flex h-10 items-end gap-1.5">
                {[55, 70, 62, 85, 78, 92, 86].map((h) => (
                  <span key={h} className="w-full rounded-sm bg-info" style={{ height: `${h}%` }} />
                ))}
              </span>
            </div>
          </div>

          <div data-depth="0.6" className="absolute top-[17rem] left-0 h-40 w-32">
            <div data-float className="h-full rotate-3 motion-safe:lg:invisible">
              <Photo src="/login/natacion-520.webp" className="border-4 border-white/80" />
            </div>
          </div>

          <div data-depth="1" className="absolute top-[18rem] left-36 w-60">
            <div data-float className={`${CARD} p-4 motion-safe:lg:invisible`}>
              <span className="text-xs font-semibold tracking-wide text-accent uppercase">
                Correo enviado
              </span>
              <span className="mt-1 block text-sm leading-snug">
                Su mamá ya sabe que Diego llegó a Natación Inicial.
              </span>
            </div>
          </div>

          <div data-depth="1.4" className="absolute right-2 bottom-0 w-56">
            <div
              data-float
              className="rotate-2 rounded-2xl bg-warning-soft p-4 text-ink shadow-2xl shadow-black/30 motion-safe:lg:invisible"
            >
              <strong className="block text-heading">Mateo Huamán</strong>
              <span className="block text-sm">Karate Infantil</span>
              <span className="mt-2 inline-block rounded-full bg-warning-solid px-2.5 py-0.5 text-xs font-semibold text-white">
                Cuota de noviembre vencida
              </span>
            </div>
          </div>

          <div data-depth="0.4" className="absolute top-[14.5rem] right-2 h-28 w-24">
            <div data-float className="h-full -rotate-6 motion-safe:lg:invisible">
              <Photo src="/login/karate-520.webp" className="border-4 border-white/80" />
            </div>
          </div>
        </div>
      </div>

      {/* The product credit, except on the product's own demo brand. */}
      {BRAND.name === PRODUCT.name ? null : (
        <p className="pt-8 text-sm text-brand-100">Con la tecnología de {PRODUCT.name}</p>
      )}
    </div>
  );
}
