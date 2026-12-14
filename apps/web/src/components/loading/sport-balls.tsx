import type { BrandSport } from '@alq/shared';
import type { CSSProperties, ReactNode } from 'react';

/**
 * F38 · original line drawings of the balls of the loading animation (48-unit grid, semantic
 * colors, so they follow the light and dark theme). Decorative: the screen reader hears the
 * loading message of `SportLoader`, never the drawings.
 */
const OUTLINE = 'fill-none stroke-heading';

const SEAMS: Record<BrandSport, ReactNode> = {
  football: (
    <>
      <path
        d="M24 16 31.6 21.5 28.7 30.5H19.3L16.4 21.5Z"
        className="fill-heading stroke-heading"
        strokeLinejoin="round"
      />
      <path
        d="M24 16V3M31.6 21.5 44 17.5M28.7 30.5 36.3 41M19.3 30.5 11.7 41M16.4 21.5 4 17.5"
        className={OUTLINE}
      />
    </>
  ),
  volleyball: (
    <path
      d="M24 24C24 14 30 7 37 6M24 24C15 29 11 36 11 42M24 24C33 29 40 29 45 26M19 4C17 12 18 20 24 24M5 30C12 28 19 27 24 24M33 42C30 34 27 28 24 24"
      className={OUTLINE}
    />
  ),
  basketball: (
    <path
      d="M24 3V45M3 24H45M10 8.5C17 16 17 32 10 39.5M38 8.5C31 16 31 32 38 39.5"
      className={OUTLINE}
    />
  ),
  tennis: <path d="M8 14Q24 25 14 42M34 6Q24 23 40 34" className={OUTLINE} />,
};

export const SPORT_LABELS: Record<BrandSport, string> = {
  football: 'balón de fútbol',
  volleyball: 'balón de vóley',
  basketball: 'balón de básquet',
  tennis: 'pelota de tenis',
};

export function SportBall({
  sport,
  className,
  style,
}: {
  sport: BrandSport;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      viewBox="0 0 48 48"
      aria-hidden="true"
      focusable="false"
      className={className}
      style={style}
      data-sport={sport}
      strokeWidth={2.2}
      strokeLinecap="round"
    >
      <circle cx="24" cy="24" r="21" className="fill-surface stroke-heading" />
      {SEAMS[sport]}
    </svg>
  );
}
