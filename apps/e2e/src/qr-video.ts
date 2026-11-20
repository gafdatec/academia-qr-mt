import { writeFileSync } from 'node:fs';
import QRCode from 'qrcode';

/**
 * Fake camera of the scanner tests: Chromium plays a `.y4m` file as the webcam
 * (`--use-file-for-fake-video-capture`), so the real scanner (getUserMedia + jsQR) reads a real
 * student QR, exactly like a phone held in front of the family's screen.
 * Y4M = a text header plus raw YUV 4:2:0 frames: black modules on white, chroma neutral.
 */
const WIDTH = 640;
const HEIGHT = 480;
const FRAMES = 5;
const QUIET_ZONE = 4;
const DARK = 16;
const LIGHT = 235;
const NEUTRAL_CHROMA = 128;

export function qrVideo(payload: string): Buffer {
  const { modules } = QRCode.create(payload, { errorCorrectionLevel: 'M' });
  const cells = modules.size + QUIET_ZONE * 2;
  const scale = Math.floor((Math.min(WIDTH, HEIGHT) * 0.85) / cells);
  const left = Math.floor((WIDTH - cells * scale) / 2);
  const top = Math.floor((HEIGHT - cells * scale) / 2);

  const luma = Buffer.alloc(WIDTH * HEIGHT, LIGHT);
  for (let row = 0; row < modules.size; row++) {
    for (let col = 0; col < modules.size; col++) {
      if (!modules.get(row, col)) continue;
      const x0 = left + (col + QUIET_ZONE) * scale;
      const y0 = top + (row + QUIET_ZONE) * scale;
      for (let y = y0; y < y0 + scale; y++) luma.fill(DARK, y * WIDTH + x0, y * WIDTH + x0 + scale);
    }
  }
  const chroma = Buffer.alloc((WIDTH / 2) * (HEIGHT / 2) * 2, NEUTRAL_CHROMA);
  const frame = Buffer.concat([Buffer.from('FRAME\n'), luma, chroma]);
  const header = Buffer.from(`YUV4MPEG2 W${WIDTH} H${HEIGHT} F10:1 Ip A1:1 C420jpeg\n`);
  return Buffer.concat([header, ...Array.from({ length: FRAMES }, () => frame)]);
}

export function writeQrVideo(path: string, payload: string): void {
  writeFileSync(path, qrVideo(payload));
}
