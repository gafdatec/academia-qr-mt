import { ImageResponse } from 'next/og';
import { findPwaAsset, pwaAssetPixels } from '@/lib/pwa/assets';
import { AppIcon, brandColor, SplashScreen } from '@/lib/pwa/brand-art';
import { requestBrand } from '@/lib/tenancy/academy-brand';
import { isPool } from '@/lib/tenancy/host';

/**
 * F40, pool only · the images of `/icon`, `/apple-icon` and `/pwa/*` drawn with the initials and
 * color of the academy of the subdomain (a rewrite of next.config.ts sends them here). Kept in memory by what they
 * look like, so a visit never draws the same image twice.
 */
export const dynamic = 'force-dynamic';

const MAX_IMAGES = 200;
const images = new Map<string, ArrayBuffer>();

const FIXED = {
  icon: { size: 64, shape: 'rounded' },
  'apple-icon': { size: 180, shape: 'square' },
} as const;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ file: string }> },
): Promise<Response> {
  const { file } = await params;
  const fixed = file === 'icon' || file === 'apple-icon' ? FIXED[file] : null;
  const asset = fixed ? null : findPwaAsset(file);
  if (!isPool() || (!fixed && !asset)) return new Response(null, { status: 404 });
  const { brand, found } = await requestBrand();
  if (!found) return new Response(null, { status: 404 });

  const look = { initials: brand.initials, color: brandColor(brand.primaryColor) };
  const key = `${look.initials}|${look.color}|${file}`;
  let png = images.get(key);
  if (!png) {
    let image: ImageResponse;
    if (fixed) {
      image = new ImageResponse(<AppIcon {...fixed} {...look} />, {
        width: fixed.size,
        height: fixed.size,
      });
    } else {
      const found = asset as NonNullable<typeof asset>;
      const { width, height } = pwaAssetPixels(found);
      image = new ImageResponse(
        found.kind === 'icon' ? (
          <AppIcon size={found.size} shape={found.shape} {...look} />
        ) : (
          <SplashScreen width={width} height={height} {...look} />
        ),
        { width, height },
      );
    }
    png = await image.arrayBuffer();
    if (images.size >= MAX_IMAGES) images.delete(images.keys().next().value ?? '');
    images.set(key, png);
  }
  return new Response(png, {
    headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=3600' },
  });
}
