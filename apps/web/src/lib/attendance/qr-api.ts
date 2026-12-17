'use client';

import {
  base64UrlToBytes,
  type QrCodeDto,
  type QrPublicKeyDto,
  type QrRotateData,
} from '@alq/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';

export interface QrPublicKey {
  raw: Uint8Array;
  /** As the API sent it (B41: in a pool it names the academy and its older key). */
  dto: QrPublicKeyDto;
}

/** Validates the key answer: anything but a raw 32-byte Ed25519 key is ignored (no local check). */
export function toPublicKey(dto: QrPublicKeyDto | undefined): QrPublicKey | null {
  if (dto?.algorithm !== 'Ed25519') return null;
  const raw = base64UrlToBytes(dto.publicKey);
  return raw?.length === 32 ? { raw, dto } : null;
}

/**
 * The academy's public key (B8 `GET /qr/public-key`) for the scanner's local check. F7 keeps a
 * copy for offline use (the B9 roster also carries it).
 */
export function useQrPublicKey(enabled = true) {
  return useQuery({
    queryKey: queryKeys.qr.publicKey,
    queryFn: ({ signal }) => apiFetch<QrPublicKeyDto>('/qr/public-key', { signal }),
    select: toPublicKey,
    staleTime: 60 * 60_000,
    enabled,
  });
}

const qrPath = (id: string, suffix = '') => `/students/${encodeURIComponent(id)}/qr${suffix}`;

/**
 * A student's QR (a credential: it lets anyone check the student in). Fetched only when staff
 * open it, never kept in the cache after the panel closes.
 */
export function useStudentQr(studentId: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.qr.student(studentId),
    queryFn: ({ signal }) => apiFetch<QrCodeDto>(qrPath(studentId), { signal }),
    enabled,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
}

/** New QR version: the previous code stops working at once (lost phone, shared screenshot). */
export function useRotateQr() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ studentId, input }: { studentId: string; input: QrRotateData }) =>
      apiFetch<QrCodeDto>(qrPath(studentId, '/rotate'), { method: 'POST', body: input }),
    onSuccess: (data, { studentId }) => client.setQueryData(queryKeys.qr.student(studentId), data),
  });
}

/** The API's SVG as an `<img>` source: an SVG in an image can never run scripts. */
export function qrImageSrc(svg: string): string | null {
  const text = svg.trim();
  if (!text.startsWith('<svg') || !text.endsWith('</svg>')) return null;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
}
