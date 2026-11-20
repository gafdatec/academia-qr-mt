import { z } from 'zod';

/**
 * B6/B14 · Private file storage keys (student photos). Production uses an S3-compatible bucket
 * (Railway Buckets, virtual-hosted URLs); development and tests keep files on disk (`local`).
 */
const s3Endpoint = z
  .url({ message: 'must be a valid S3 endpoint URL' })
  .refine((value) => URL.canParse(value) && ['https:', 'http:'].includes(new URL(value).protocol), {
    message: 'must use https: or http:',
  })
  .refine((value) => URL.canParse(value) && new URL(value).pathname === '/', {
    message: 'must be an origin without path',
  });

export const storageEnvShape = {
  /** `s3` (required in production: Railway Buckets) or `local` (development/tests: files on disk). */
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  /** S3 endpoint origin, e.g. `https://storage.railway.app` (Railway bucket variable ENDPOINT). */
  S3_ENDPOINT: s3Endpoint.optional(),
  /** Bucket name (Railway bucket variable BUCKET; may carry a generated suffix). */
  S3_BUCKET: z
    .string()
    .regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, { message: 'must be a bucket name' })
    .optional(),
  S3_REGION: z
    .string()
    .regex(/^[a-z0-9-]{2,32}$/, { message: 'must be a region such as auto or us-east-1' })
    .default('auto'),
  /** Server-only bucket credentials (Railway bucket variables ACCESS_KEY_ID / SECRET_ACCESS_KEY). */
  S3_ACCESS_KEY_ID: z.string().min(8).max(200).optional(),
  S3_SECRET_ACCESS_KEY: z.string().min(16).max(200).optional(),
  /** `virtual` (Railway Buckets) or `path` (MinIO). */
  S3_URL_STYLE: z.enum(['virtual', 'path']).default('virtual'),
  STORAGE_PHOTOS_BUCKET: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/, { message: 'must be a bucket name' })
    .default('student-photos'),
  STORAGE_SIGNED_URL_TTL_SECONDS: z.coerce.number().int().min(30).max(3_600).default(300),
  /** `local` driver only: folder for the files (relative to the API working directory). */
  STORAGE_LOCAL_DIR: z.string().min(1).default('.storage'),
};

type StorageEnv = {
  NODE_ENV: string;
  STORAGE_DRIVER: 'local' | 's3';
  S3_ENDPOINT?: string;
  S3_BUCKET?: string;
  S3_REGION: string;
  S3_ACCESS_KEY_ID?: string;
  S3_SECRET_ACCESS_KEY?: string;
  S3_URL_STYLE: 'virtual' | 'path';
};

const S3_REQUIRED = [
  'S3_ENDPOINT',
  'S3_BUCKET',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
] as const;

/** Cross-field rules (called from the env schema's superRefine). */
export function checkStorage(env: StorageEnv, ctx: z.RefinementCtx): void {
  if (env.STORAGE_DRIVER === 's3') {
    for (const key of S3_REQUIRED) {
      if (!env[key]) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'is required with STORAGE_DRIVER=s3',
        });
      }
    }
  }
  if (env.NODE_ENV !== 'production') return;
  if (env.STORAGE_DRIVER !== 's3') {
    ctx.addIssue({ code: 'custom', path: ['STORAGE_DRIVER'], message: 'must be s3 in production' });
  }
  if (env.S3_ENDPOINT && !env.S3_ENDPOINT.startsWith('https://')) {
    ctx.addIssue({
      code: 'custom',
      path: ['S3_ENDPOINT'],
      message: 'must use https in production',
    });
  }
}

export interface S3Settings {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  urlStyle: 'virtual' | 'path';
}

/** Removes the flat `S3_*` keys and returns them grouped (null unless STORAGE_DRIVER=s3). */
export function groupS3<T extends StorageEnv>(
  env: T,
): {
  S3: S3Settings | null;
  rest: Omit<
    T,
    | 'S3_ENDPOINT'
    | 'S3_BUCKET'
    | 'S3_REGION'
    | 'S3_ACCESS_KEY_ID'
    | 'S3_SECRET_ACCESS_KEY'
    | 'S3_URL_STYLE'
  >;
} {
  const {
    S3_ENDPOINT,
    S3_BUCKET,
    S3_REGION,
    S3_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY,
    S3_URL_STYLE,
    ...rest
  } = env;
  const S3 =
    env.STORAGE_DRIVER === 's3' &&
    S3_ENDPOINT &&
    S3_BUCKET &&
    S3_ACCESS_KEY_ID &&
    S3_SECRET_ACCESS_KEY
      ? {
          endpoint: S3_ENDPOINT,
          bucket: S3_BUCKET,
          region: S3_REGION,
          accessKeyId: S3_ACCESS_KEY_ID,
          secretAccessKey: S3_SECRET_ACCESS_KEY,
          urlStyle: S3_URL_STYLE,
        }
      : null;
  return { S3, rest };
}

/**
 * Railway's private network (`<service>.railway.internal`) is WireGuard-encrypted and offers
 * no TLS for Redis: plain `redis://` is accepted in production only for those hosts.
 */
export function isRailwayPrivateHost(url: string): boolean {
  if (!URL.canParse(url)) return false;
  return new URL(url).hostname.endsWith('.railway.internal');
}
