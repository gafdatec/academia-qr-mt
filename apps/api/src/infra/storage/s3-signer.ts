import { createHash, createHmac } from 'node:crypto';

/**
 * AWS Signature Version 4 for S3-compatible object storage (Railway Buckets in production,
 * MinIO in the B14 smoke test). Only what the photo storage needs: header-signed requests
 * and presigned GET URLs. No SDK dependency (same approach as the former Supabase driver).
 * Reference: https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-authenticating-requests.html
 */

export interface S3Credentials {
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
}

export const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
export const UNSIGNED_PAYLOAD = 'UNSIGNED-PAYLOAD';
const ALGORITHM = 'AWS4-HMAC-SHA256';
const SERVICE = 's3';

export function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data, 'utf8').digest();
}

/** RFC 3986 encoding as S3 expects it (`encodeURIComponent` leaves `!'()*` alone). */
export function uriEncode(value: string, keepSlash = false): string {
  const encoded = encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return keepSlash ? encoded.replace(/%2F/g, '/') : encoded;
}

/** `20130524T000000Z` */
export function amzDate(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
}

function scope(date: string, region: string): string {
  return `${date.slice(0, 8)}/${region}/${SERVICE}/aws4_request`;
}

function signingKey(secret: string, date: string, region: string): Buffer {
  const kDate = hmac(`AWS4${secret}`, date.slice(0, 8));
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, SERVICE);
  return hmac(kService, 'aws4_request');
}

function canonicalQuery(query: Record<string, string>): string {
  return Object.keys(query)
    .sort()
    .map((k) => `${uriEncode(k)}=${uriEncode(query[k] ?? '')}`)
    .join('&');
}

export interface CanonicalInput {
  method: string;
  /** Already encoded absolute path, e.g. `/students/x.webp`. */
  path: string;
  query: Record<string, string>;
  /** Lower-case header names; `host` included. */
  headers: Record<string, string>;
  payloadHash: string;
}

function canonicalRequest(input: CanonicalInput): { text: string; signedHeaders: string } {
  const names = Object.keys(input.headers)
    .map((h) => h.toLowerCase())
    .sort();
  const lower = Object.fromEntries(
    Object.entries(input.headers).map(([k, v]) => [k.toLowerCase(), v]),
  );
  const canonicalHeaders = names
    .map((h) => `${h}:${String(lower[h]).trim().replace(/\s+/g, ' ')}\n`)
    .join('');
  const signedHeaders = names.join(';');
  const text = [
    input.method,
    input.path,
    canonicalQuery(input.query),
    canonicalHeaders,
    signedHeaders,
    input.payloadHash,
  ].join('\n');
  return { text, signedHeaders };
}

function signature(creds: S3Credentials, date: string, canonical: string): string {
  const stringToSign = [ALGORITHM, date, scope(date, creds.region), sha256Hex(canonical)].join(
    '\n',
  );
  return createHmac('sha256', signingKey(creds.secretAccessKey, date, creds.region))
    .update(stringToSign, 'utf8')
    .digest('hex');
}

/**
 * Signs a request in the `Authorization` header. `headers` must already contain `host`,
 * `x-amz-date` (= `date`) and `x-amz-content-sha256` (= `payloadHash`).
 */
export function authorizationHeader(
  creds: S3Credentials,
  date: string,
  input: CanonicalInput,
): string {
  const { text, signedHeaders } = canonicalRequest(input);
  return `${ALGORITHM} Credential=${creds.accessKeyId}/${scope(date, creds.region)}, SignedHeaders=${signedHeaders}, Signature=${signature(creds, date, text)}`;
}

/** Query string (without `?`) of a presigned GET, signed headers = host only. */
export function presignedQuery(
  creds: S3Credentials,
  date: string,
  host: string,
  path: string,
  expiresSeconds: number,
): string {
  const query: Record<string, string> = {
    'X-Amz-Algorithm': ALGORITHM,
    'X-Amz-Credential': `${creds.accessKeyId}/${scope(date, creds.region)}`,
    'X-Amz-Date': date,
    'X-Amz-Expires': String(expiresSeconds),
    'X-Amz-SignedHeaders': 'host',
  };
  const { text } = canonicalRequest({
    method: 'GET',
    path,
    query,
    headers: { host },
    payloadHash: UNSIGNED_PAYLOAD,
  });
  return `${canonicalQuery(query)}&X-Amz-Signature=${signature(creds, date, text)}`;
}
