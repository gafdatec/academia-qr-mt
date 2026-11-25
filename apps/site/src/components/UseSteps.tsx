'use client';

import { useRef } from 'react';
import { USE_STEPS } from '@/content/site';
import { gsap, MOTION_OK, useGSAP } from '@/lib/gsap';

/** "Cómo funciona": the chalk line between the three steps follows the scroll. */
export function UseSteps() {
  const root = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        // ScrollTrigger on a top-level tween, scrub only (official skill gsap-scrolltrigger).
        gsap.fromTo(
          '.steps-progress',
          { scaleY: 0 },
          {
            scaleY: 1,
            ease: 'none',
            scrollTrigger: { trigger: root.current, start: 'top 70%', end: 'bottom 55%', scrub: 1 },
          },
        );
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <div ref={root} className="steps-wrap">
      <span className="steps-track" aria-hidden="true">
        <span className="steps-progress" />
      </span>
      <ol className="steps">
        {USE_STEPS.map((s, i) => (
          <li key={s.title} className="step">
            <span className="step-num" aria-hidden="true">
              {i + 1}
            </span>
            <h3>{s.title}</h3>
            <p>{s.text}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
