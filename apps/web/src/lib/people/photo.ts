import { PHOTO_CONTENT_TYPES, PHOTO_MAX_BYTES } from '@alq/shared';

/**
 * Student photos (B6): the browser resizes and RE-ENCODES the picture before uploading it, so
 * the upload is small and carries no EXIF metadata (GPS, device). The API still checks the
 * real bytes (magic numbers, ≤ 1 MB) and the image consent.
 */
export const PHOTO_MAX_EDGE = 640;
export const PHOTO_ACCEPT = PHOTO_CONTENT_TYPES.join(',');
/** Bigger inputs are refused before decoding (a phone photo is 2–8 MB). */
export const PHOTO_MAX_INPUT_BYTES = 15_000_000;

export type PhotoProblem = 'type' | 'too-big' | 'decode' | 'encode';

export const PHOTO_PROBLEMS: Record<PhotoProblem, string> = {
  type: 'Elige una imagen JPG, PNG o WebP.',
  'too-big': 'La imagen es demasiado grande (máximo 15 MB).',
  decode: 'No pudimos leer la imagen. Prueba con otra foto.',
  encode: 'No pudimos preparar la foto en este dispositivo. Prueba con otra imagen.',
};

export class PhotoError extends Error {
  constructor(readonly problem: PhotoProblem) {
    super(PHOTO_PROBLEMS[problem]);
    this.name = 'PhotoError';
  }
}

/** Size that fits inside `max` × `max` keeping the aspect ratio (never upscales). */
export function fitWithin(
  width: number,
  height: number,
  max: number = PHOTO_MAX_EDGE,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 0, height: 0 };
  const scale = Math.min(1, max / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Checks done before decoding (type is only a hint; the API checks the bytes). */
export function checkPhotoFile(file: Pick<File, 'type' | 'size'>): PhotoProblem | null {
  if (!(PHOTO_CONTENT_TYPES as readonly string[]).includes(file.type)) return 'type';
  if (file.size > PHOTO_MAX_INPUT_BYTES) return 'too-big';
  return null;
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

/** Resized JPEG (≤ 640 px, ≤ 1 MB) ready for `PUT /students/:id/photo`. */
export async function preparePhoto(file: File): Promise<Blob> {
  const problem = checkPhotoFile(file);
  if (problem) throw new PhotoError(problem);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file); // applies the EXIF orientation
  } catch {
    throw new PhotoError('decode');
  }
  const size = fitWithin(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d');
  if (!context) throw new PhotoError('encode');
  context.fillStyle = '#ffffff'; // transparent PNGs get a white background in JPEG
  context.fillRect(0, 0, size.width, size.height);
  context.drawImage(bitmap, 0, 0, size.width, size.height);
  bitmap.close();
  for (const quality of [0.85, 0.75, 0.6, 0.45]) {
    const blob = await toBlob(canvas, quality);
    if (blob && blob.type === 'image/jpeg' && blob.size <= PHOTO_MAX_BYTES) return blob;
  }
  throw new PhotoError('encode');
}

/**
 * A signed photo URL is rendered only when it is https (S3 presigned URL) or our own origin
 * (local storage driver in development). The CSP `img-src` is the real gate.
 */
export function isSafePhotoUrl(url: string, origin: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url, origin);
  } catch {
    return false;
  }
  if (parsed.username || parsed.password) return false;
  return parsed.protocol === 'https:' || parsed.origin === origin;
}
