/**
 * Reads QR codes from the camera video. Native `BarcodeDetector` where the browser has it
 * (Chrome/Edge on Android), otherwise `jsQR` on a downscaled canvas frame (iOS Safari, Firefox),
 * loaded only when needed. Everything runs on the phone: no frame ever leaves it.
 */
export interface FrameDecoder {
  kind: 'native' | 'js';
  decode(video: HTMLVideoElement): Promise<string | null>;
}

/** Minimal typing of the Barcode Detection API (not in TypeScript's DOM lib). */
interface DetectedBarcode {
  rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedBarcode[]>;
}
interface BarcodeDetectorClass {
  new (options: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats(): Promise<string[]>;
}

/** Frames are decoded at most this wide/high (enough for a phone screen at arm's length). */
export const MAX_FRAME_EDGE = 720;

/** Size of the analysed frame: fits in MAX_FRAME_EDGE, keeps the aspect, never upscales. */
export function frameSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, MAX_FRAME_EDGE / Math.max(width, height, 1));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

async function nativeDecoder(): Promise<FrameDecoder | null> {
  const Detector = (globalThis as { BarcodeDetector?: BarcodeDetectorClass }).BarcodeDetector;
  if (!Detector) return null;
  try {
    const formats = await Detector.getSupportedFormats();
    if (!formats.includes('qr_code')) return null;
    const detector = new Detector({ formats: ['qr_code'] });
    return {
      kind: 'native',
      decode: async (video) => {
        const found = await detector.detect(video);
        return found[0]?.rawValue ?? null;
      },
    };
  } catch {
    return null;
  }
}

async function jsDecoder(): Promise<FrameDecoder> {
  const { default: jsQR } = await import('jsqr');
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  return {
    kind: 'js',
    decode: async (video) => {
      if (!context || video.videoWidth === 0 || video.videoHeight === 0) return null;
      const { width, height } = frameSize(video.videoWidth, video.videoHeight);
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      context.drawImage(video, 0, 0, width, height);
      const image = context.getImageData(0, 0, width, height);
      return jsQR(image.data, width, height, { inversionAttempts: 'dontInvert' })?.data ?? null;
    },
  };
}

export async function createFrameDecoder(): Promise<FrameDecoder> {
  return (await nativeDecoder()) ?? jsDecoder();
}
