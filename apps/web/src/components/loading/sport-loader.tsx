'use client';

import type { CSSProperties } from 'react';
import { Wordmark } from '@/components/brand/wordmark';
import { sportSequence, sportShift } from '@/lib/loading/sport-order';
import { useBrand } from '@/lib/tenancy/brand-context';
import { cn } from '@/lib/utils';
import { SportBall } from './sport-balls';

/**
 * F38 (M2) · full-screen loading of the app: a bouncing ball that turns into the ball of each
 * sport, over the academy's wordmark. CSS only (loading.css), so it moves from the first paint of
 * the server HTML; it never waits for anything: the screen replaces it as soon as the data is
 * there (the scanner opens at once). Appears only after 150 ms, still for reduced motion.
 */
export function SportLoader({ label, className }: { label: string; className?: string }) {
  const brand = useBrand();
  const sports = sportSequence(brand.sport);
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'alq-loading-in flex min-h-dvh flex-col items-center justify-center gap-6 px-6',
        className,
      )}
    >
      <div className="alq-sport" aria-hidden="true" data-testid="sport-loader">
        <div className="alq-sport__ball">
          <div className="alq-sport__spin">
            {sports.map((sport, index) => (
              <SportBall
                key={sport}
                sport={sport}
                className="alq-sport__icon"
                style={{ '--alq-shift': sportShift(index, sports.length) } as CSSProperties}
              />
            ))}
          </div>
        </div>
        <div className="alq-sport__shadow" />
      </div>
      <div aria-hidden="true" className="text-sm opacity-80">
        <Wordmark />
      </div>
      <p className="text-sm font-semibold text-muted">{label}</p>
    </div>
  );
}
