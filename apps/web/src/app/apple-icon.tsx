import { ImageResponse } from 'next/og';
import { AppIcon } from '@/lib/pwa/brand-art';

/**
 * Home-screen icon of iPhone/iPad (`<link rel="apple-touch-icon">`, F13). Full bleed: iOS
 * rounds the corners itself and turns transparent corners black. Static, built once.
 */
export const size = { width: 180, height: 180 };
export const contentType = 'image/png';

export default function AppleIcon() {
  return new ImageResponse(<AppIcon size={180} shape="square" />, size);
}
