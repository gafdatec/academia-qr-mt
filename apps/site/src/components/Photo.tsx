import { PHOTO_WIDTHS } from '@/content/site';

interface Props {
  id: string;
  alt: string;
  shape: keyof typeof PHOTO_WIDTHS;
  sizes: string;
  className?: string;
  priority?: boolean;
}

/** Ratio of the files in public/fotos (wide 3:2, tall 4:5), so the box is reserved before load. */
const RATIO = { wide: [3, 2], tall: [4, 5] } as const;

export function Photo({ id, alt, shape, sizes, className, priority = false }: Props) {
  const widths = PHOTO_WIDTHS[shape];
  const [rw, rh] = RATIO[shape];
  const max = widths[widths.length - 1] ?? 960;
  return (
    // biome-ignore lint/performance/noImgElement: static export; photos are pre-optimized WebP with srcset (next/image optimizer is off)
    <img
      className={className}
      src={`/fotos/${id}-${max}.webp`}
      srcSet={widths.map((w) => `/fotos/${id}-${w}.webp ${w}w`).join(', ')}
      sizes={sizes}
      width={max}
      height={Math.round((max * rh) / rw)}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'auto'}
      decoding="async"
    />
  );
}
