import { ImageResponse } from 'next/og';
import { AppIcon } from '@/lib/pwa/brand-art';

/** Favicon (WHITE-LABEL): the academy initials on the brand color. Static, built once. */
export const size = { width: 64, height: 64 };
export const contentType = 'image/png';

export default function Icon() {
  return new ImageResponse(<AppIcon size={64} shape="rounded" />, size);
}
