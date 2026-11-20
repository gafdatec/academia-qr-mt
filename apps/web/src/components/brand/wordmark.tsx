import { BRAND } from '@alq/shared';
import { cn } from '@/lib/utils';

/**
 * Wordmark of the academy (WHITE-LABEL, `packages/shared/src/brand.ts`): its logo when
 * `BRAND.logo` is set (file in `public/brand/`), otherwise the name over the subtitle.
 */
export function Wordmark({ className, inverse }: { className?: string; inverse?: boolean }) {
  if (BRAND.logo)
    return (
      <span className={cn('flex flex-col leading-none', className)}>
        {/* biome-ignore lint/performance/noImgElement: small local brand file (often SVG); next/image adds nothing here */}
        <img src={BRAND.logo.src} alt={BRAND.logo.alt} className="h-[3em] w-auto object-contain" />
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
        {BRAND.shortName}
      </span>
      {BRAND.subtitle ? (
        <span
          className={cn(
            'mt-1 text-[0.95em] font-semibold',
            inverse ? 'text-brand-100' : 'text-accent',
          )}
        >
          {BRAND.subtitle}
        </span>
      ) : null}
    </span>
  );
}
