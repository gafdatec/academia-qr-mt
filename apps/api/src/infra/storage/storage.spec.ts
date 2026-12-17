import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInAcademy } from '@alq/database';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { detectImageType } from './image.js';
import { LocalSigner } from './local-signer.js';
import { LocalObjectStorage } from './local-storage.js';
import { academyObjectKey, assertObjectKey } from './object-storage.js';
import {
  amzDate,
  authorizationHeader,
  EMPTY_SHA256,
  presignedQuery,
  sha256Hex,
  uriEncode,
} from './s3-signer.js';
import { S3ObjectStorage } from './s3-storage.js';

const ID = '0193a6f2-1c2d-7e3f-8a4b-5c6d7e8f9a0b';
const KEY = `students/${ID}/${ID}.webp`;
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]);

describe('detectImageType', () => {
  it('recognizes jpeg, png and webp by their bytes', () => {
    expect(detectImageType(JPEG)).toBe('image/jpeg');
    expect(detectImageType(PNG)).toBe('image/png');
    expect(detectImageType(WEBP)).toBe('image/webp');
  });

  it('rejects anything else (svg, gif, html, empty)', () => {
    for (const bad of ['<svg onload=alert(1)>', 'GIF89a....', '<html>', '']) {
      expect(detectImageType(Buffer.from(bad))).toBeNull();
    }
  });
});

describe('object keys', () => {
  it('accepts student photo keys, refuses traversal, urls and other extensions', () => {
    expect(() => assertObjectKey(KEY)).not.toThrow();
    for (const bad of [
      `students/${ID}/../../etc/passwd.jpg`,
      `/students/${ID}/x.jpg`,
      'https://evil.example/x.jpg',
      `students/${ID}/x.svg`,
      `students/${ID}/X.JPG`,
    ]) {
      expect(() => assertObjectKey(bad), bad).toThrow();
    }
  });
});

describe('LocalSigner', () => {
  const signer = new LocalSigner('unit-test-secret-0123456789abcdef0123');

  it('round-trips a key until it expires', () => {
    const token = signer.sign(KEY, 2_000);
    expect(signer.verify(token, 1_999)).toBe(KEY);
    expect(signer.verify(token, 2_000)).toBeNull();
  });

  it('rejects tampered, foreign and malformed tokens', () => {
    const token = signer.sign(KEY, Date.now() + 60_000);
    const [payload, mac] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ k: KEY.replace('webp', 'png'), e: 9e15 })).toString(
      'base64url',
    );
    expect(signer.verify(`${forged}.${mac}`)).toBeNull();
    expect(signer.verify(`${payload}.${mac}x`)).toBeNull();
    expect(new LocalSigner('another-secret-0123456789abcdef0123').verify(token)).toBeNull();
    for (const bad of ['', 'a.b.c', 'nodot', `${payload}.`]) expect(signer.verify(bad)).toBeNull();
  });

  it('never signs a key outside the allowed shape', () => {
    const bad = Buffer.from(JSON.stringify({ k: '../x.jpg', e: 9e15 })).toString('base64url');
    const s = new LocalSigner('unit-test-secret-0123456789abcdef0123');
    const mac = s.sign('../x.jpg', 9e15).split('.')[1];
    expect(s.verify(`${bad}.${mac}`)).toBeNull();
  });
});

describe('LocalObjectStorage', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'alq-storage-'));
  const signer = new LocalSigner('unit-test-secret-0123456789abcdef0123');
  const storage = new LocalObjectStorage(
    dir,
    'student-photos',
    () => 'http://localhost:3000/',
    signer,
  );
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it('writes, reads, signs and removes', async () => {
    await storage.put(KEY, WEBP);
    expect(await storage.read(KEY)).toEqual(WEBP);
    const url = await storage.signedUrl(KEY, 60);
    expect(url).toMatch(/^http:\/\/localhost:3000\/api\/v1\/storage\/local\/[\w-]+\.[\w-]+$/);
    expect(signer.verify(url.split('/').pop() ?? '')).toBe(KEY);
    await storage.remove([KEY, KEY]);
    expect(await storage.read(KEY)).toBeNull();
  });

  it('never overwrites an existing object and refuses bad keys', async () => {
    await storage.put(KEY, WEBP);
    await expect(storage.put(KEY, JPEG)).rejects.toThrow();
    await expect(storage.put('../escape.jpg', JPEG)).rejects.toThrow('invalid object key');
  });
});

describe('B41 · object keys of an academy', () => {
  const A = '0190f3a2-7c41-7d2e-9a0b-00000000000a';
  const B = '0190f3a2-7c41-7d2e-9a0b-00000000000b';

  it('builds keys under the academy and refuses those of another one or without a scope', () => {
    const key = runInAcademy(A, () => academyObjectKey(KEY));
    expect(key).toBe(`academies/${A}/${KEY}`);
    expect(() => runInAcademy(A, () => assertObjectKey(key))).not.toThrow();
    expect(() => runInAcademy(B, () => assertObjectKey(key))).toThrow('invalid object key');
    expect(() => assertObjectKey(key)).toThrow('invalid object key');
    expect(() => runInAcademy(A, () => assertObjectKey(KEY))).not.toThrow(); // before B41
    expect(() => academyObjectKey(KEY)).toThrow(/academy/);
  });
});

describe('S3 signature v4 (AWS reference examples)', () => {
  const creds = {
    accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
    secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    region: 'us-east-1',
  };
  const date = '20130524T000000Z';

  it('signs a header-authenticated GET exactly like the AWS documentation', () => {
    const header = authorizationHeader(creds, date, {
      method: 'GET',
      path: '/test.txt',
      query: {},
      headers: {
        host: 'examplebucket.s3.amazonaws.com',
        range: 'bytes=0-9',
        'x-amz-content-sha256': EMPTY_SHA256,
        'x-amz-date': date,
      },
      payloadHash: EMPTY_SHA256,
    });
    expect(header).toBe(
      'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, ' +
        'SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, ' +
        'Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41',
    );
  });

  it('presigns a GET exactly like the AWS documentation', () => {
    const query = presignedQuery(creds, date, 'examplebucket.s3.amazonaws.com', '/test.txt', 86400);
    expect(query).toContain(
      'X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request',
    );
    expect(query).toMatch(
      /&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404$/,
    );
  });

  it('encodes like S3 (RFC 3986) and formats the date', () => {
    expect(uriEncode("a b!'()*/c")).toBe('a%20b%21%27%28%29%2A%2Fc');
    expect(uriEncode('students/x-1.webp', true)).toBe('students/x-1.webp');
    expect(amzDate(new Date('2026-11-18T03:04:05.678Z'))).toBe('20261118T030405Z');
  });
});

describe('S3ObjectStorage', () => {
  const NOW = new Date('2026-11-18T12:00:00.000Z');
  const options = {
    endpoint: 'https://storage.example.com',
    bucket: 'student-photos-a1b2',
    region: 'auto',
    accessKeyId: 'tid_access_key_0123',
    secretAccessKey: 'tsec_secret_key_0123456789',
    urlStyle: 'virtual' as const,
  };
  const ok = () => new Response(null, { status: 200 });

  it('uploads with a signed PUT on the virtual-hosted bucket', async () => {
    const fetchFn = vi.fn(async () => ok());
    const s = new S3ObjectStorage(options, fetchFn, () => NOW);
    expect(s.publicOrigin).toBe('https://student-photos-a1b2.storage.example.com');
    await s.put(KEY, WEBP, 'image/webp');
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://student-photos-a1b2.storage.example.com/${KEY}`);
    expect(init.method).toBe('PUT');
    const headers = init.headers as Record<string, string>;
    expect(headers['content-type']).toBe('image/webp');
    expect(headers['x-amz-date']).toBe('20261118T120000Z');
    expect(headers['x-amz-content-sha256']).toBe(sha256Hex(WEBP));
    expect(headers.authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=tid_access_key_0123\/20261118\/auto\/s3\/aws4_request, SignedHeaders=cache-control;content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/,
    );
    expect(headers).not.toHaveProperty('host');
    expect(JSON.stringify(headers)).not.toContain(options.secretAccessKey);
  });

  it('uses path-style URLs when asked (MinIO) and removes one key at a time', async () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 204 }));
    const s = new S3ObjectStorage(
      { ...options, endpoint: 'http://minio:9000', urlStyle: 'path' },
      fetchFn,
      () => NOW,
    );
    await s.remove([KEY, KEY]);
    await s.remove([]);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`http://minio:9000/student-photos-a1b2/${KEY}`);
    expect(init.method).toBe('DELETE');
    expect((init.headers as Record<string, string>)['x-amz-content-sha256']).toBe(EMPTY_SHA256);
    await expect(s.remove(['../x.jpg'])).rejects.toThrow('invalid object key');
  });

  it('presigns short-lived read URLs without calling the network', async () => {
    const fetchFn = vi.fn(async () => ok());
    const s = new S3ObjectStorage(options, fetchFn, () => NOW);
    const url = new URL(await s.signedUrl(KEY, 300));
    expect(url.origin).toBe(s.publicOrigin);
    expect(url.pathname).toBe(`/${KEY}`);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
    expect(url.searchParams.get('X-Amz-SignedHeaders')).toBe('host');
    expect(url.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);
    expect(url.toString()).not.toContain(options.secretAccessKey);
    expect(fetchFn).not.toHaveBeenCalled();
    await expect(s.signedUrl('https://evil/x.jpg', 60)).rejects.toThrow('invalid object key');
  });

  it('maps network errors and non-2xx answers to 503 STORAGE_UNAVAILABLE', async () => {
    const down = new S3ObjectStorage(options, async () => {
      throw new TypeError('fetch failed');
    });
    await expect(down.put(KEY, WEBP, 'image/webp')).rejects.toMatchObject({
      code: 'STORAGE_UNAVAILABLE',
    });
    const denied = new S3ObjectStorage(
      options,
      async () => new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 }),
    );
    await expect(denied.remove([KEY])).rejects.toMatchObject({ code: 'STORAGE_UNAVAILABLE' });
  });
});

describe('PB14 · files of an academy that is being deleted', () => {
  const list = (keys: string[]) =>
    new Response(
      `<ListBucketResult>${keys.map((k) => `<Contents><Key>${k}</Key></Contents>`).join('')}</ListBucketResult>`,
    );
  const s3 = (fetchFn: typeof fetch) =>
    new S3ObjectStorage(
      {
        endpoint: 'https://storage.example.com',
        bucket: 'photos',
        urlStyle: 'virtual',
        accessKeyId: 'id',
        secretAccessKey: 'secret',
        region: 'auto',
      },
      fetchFn,
    );
  const run = (fetchFn: typeof fetch) => runInAcademy(ID, () => s3(fetchFn).removeAcademy());

  it('lists its prefix and deletes until nothing is left', async () => {
    const left = new Set([`academies/${ID}/students/${ID}/a.webp`, `academies/${ID}/brand/b.png`]);
    const calls: string[] = [];
    await run(async (url, init) => {
      const u = new URL(String(url));
      calls.push(`${init?.method} ${u.pathname}${u.search}`);
      if (init?.method === 'GET') return list([...left]);
      left.delete(u.pathname.slice(1));
      return new Response(null, { status: 204 });
    });
    expect(left.size).toBe(0);
    const listed = `GET /?list-type=2&prefix=academies%2F${ID}%2F`;
    expect([calls[0], calls.at(-1), calls.length]).toEqual([listed, listed, 4]);
  });

  it('never deletes a key out of the prefix, and a failed list is not an empty one', async () => {
    for (const key of [
      `academies/${KEY}/x.png`,
      `academies/${ID}/../x.png`,
      `academies/${ID}/&amp;.png`,
    ]) {
      const fetchFn = vi.fn(async () => list([key]));
      await expect(run(fetchFn), key).rejects.toMatchObject({ code: 'STORAGE_UNAVAILABLE' });
      expect(fetchFn).toHaveBeenCalledTimes(1);
    }
    await expect(run(async () => new Response('', { status: 403 }))).rejects.toThrow();
    await expect(s3(fetch).removeAcademy()).rejects.toThrow(); // no academy in the scope
  });
});
