import { ImageResponse } from 'next/og';
import { findPwaAsset, PWA_ASSETS, pwaAssetPixels } from '@/lib/pwa/assets';
import { AppIcon, SplashScreen } from '@/lib/pwa/brand-art';

/**
 * PNG icons and iOS launch images of the installed app (F13), all rendered once at `next build`
 * (static, no request data). Unknown names are 404: `dynamicParams = false`.
 */
export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams(): Array<{ asset: string }> {
  return PWA_ASSETS.map((asset) => ({ asset: asset.file }));
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ asset: string }> },
): Promise<Response> {
  const asset = findPwaAsset((await params).asset);
  if (!asset) return new Response(null, { status: 404 });
  const { width, height } = pwaAssetPixels(asset);
  const art =
    asset.kind === 'icon' ? (
      <AppIcon size={asset.size} shape={asset.shape} />
    ) : (
      <SplashScreen width={width} height={height} />
    );
  return new ImageResponse(art, { width, height });
}
