'use client';

import { useBrand } from '@/lib/tenancy/brand-context';
import { cn } from '@/lib/utils';

/**
 * Wordmark of the academy (WHITE-LABEL, `packages/shared/src/brand.ts`): its logo when
 * `brand.logo` is set (file in `public/brand/`), otherwise the name over the subtitle.
 */
export function Wordmark({ className, inverse }: { className?: string; inverse?: boolean }) {
  const brand = useBrand();
  if (brand.logo)
    return (
      <span
        className={cn(
          // F28: a logo drawn for light backgrounds stays readable on the brand color (inverse)
          // and in the dark theme on a white plate.
          'flex flex-col leading-none',
          inverse
            ? 'w-fit rounded-lg bg-white px-2.5 py-1.5'
            : 'dark:w-fit dark:rounded-lg dark:bg-white dark:px-2 dark:py-1',
          className,
        )}
      >
        {/* biome-ignore lint/performance/noImgElement: small local brand file (often SVG); next/image adds nothing here */}
        <img
          src={brand.logo.src}
          alt={brand.logo.alt}
          className={cn(
            'w-auto max-w-full object-contain object-left',
            inverse ? 'h-[2.2em]' : 'h-[3em]',
          )}
        />
      </span>
    );
  return (
    <span className={cn('flex flex-col leading-none', className)}>
      <span
        className={cn(
          'text-[1.65em] font-extrabold tracking-tight',
          inverse ? 'text-white' : 'text-heading',
        )}
      >
        {brand.shortName}
      </span>
      {brand.subtitle ? (
        <span
          className={cn(
            'mt-1 text-[0.95em] font-semibold',
            inverse ? 'text-brand-100' : 'text-accent',
          )}
        >
          {brand.subtitle}
        </span>
      ) : null}
    </span>
  );
}
