import QRCode from 'qrcode';

/**
 * SVG of a QR payload: error correction M (survives a cracked or dim phone screen), 2-module
 * quiet zone, black on white, no external resources. ~115 chars → version 6 (41×41); ALQR2 (B41)
 * ~140 chars → version 8 (49×49).
 */
export function qrSvg(payload: string): Promise<string> {
  return QRCode.toString(payload, {
    type: 'svg',
    errorCorrectionLevel: 'M',
    margin: 2,
    color: { dark: '#000000', light: '#ffffff' },
  });
}
