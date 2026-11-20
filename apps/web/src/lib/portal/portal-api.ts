'use client';

import type {
  AttendanceDto,
  GuardianDto,
  GuardianSelfUpdateData,
  Page,
  QrCodeDto,
  StudentSummaryDto,
} from '@alq/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { apiFetch } from '@/lib/api/client';
import { isApiError } from '@/lib/api/errors';
import { refreshPeople } from '@/lib/people/refresh';
import { queryKeys } from '@/lib/query-keys';
import { monthRange } from './calendar';
import {
  deleteFamilyQr,
  listFamilyQrs,
  loadFamilyQr,
  pruneFamilyQrs,
  type QrOwner,
  saveFamilyQr,
} from './family-qr-store';

/**
 * Data of the family portal (F9). Nothing here sends `x-site-id`: for GUARDIAN and STUDENT the
 * API scopes every answer by ownership (their children / themselves) and hides staff fields.
 */

/** `GET /students`: the guardian's children, or the student alone (links allow at most a few). */
export function useMyStudents(enabled = true) {
  return useQuery({
    queryKey: queryKeys.portal.students,
    queryFn: ({ signal }) =>
      apiFetch<Page<StudentSummaryDto>>('/students?page=1&pageSize=100', { signal }),
    enabled,
  });
}

export interface FamilyQr {
  studentId: string;
  qrVersion: number;
  svg: string;
  /** `device` = the copy kept on this phone (no connection or the API did not answer). */
  source: 'server' | 'device';
  savedAt: number;
}

/** Answers that mean "this student is not yours (any more)" or "sign in again": never a copy. */
function isFinal(error: unknown): boolean {
  return isApiError(error) && [401, 403, 404].includes(error.status);
}

/**
 * Network first; every good answer replaces the copy on the phone. Without an answer (no
 * connection, 5xx, rate limit) the copy is shown instead. 403/404 delete the copy.
 */
export async function fetchFamilyQr(
  userId: string,
  owner: QrOwner,
  signal?: AbortSignal,
): Promise<FamilyQr> {
  try {
    const qr = await apiFetch<QrCodeDto>(`/students/${encodeURIComponent(owner.id)}/qr`, {
      signal,
    });
    const savedAt = Date.now();
    await saveFamilyQr(userId, owner, qr, savedAt);
    return {
      studentId: owner.id,
      qrVersion: qr.qrVersion,
      svg: qr.svg,
      source: 'server',
      savedAt,
    };
  } catch (error) {
    if (signal?.aborted) throw error;
    if (isFinal(error)) {
      if (isApiError(error) && error.status !== 401) await deleteFamilyQr(userId, owner.id);
      throw error;
    }
    const copy = await loadFamilyQr(userId, owner.id);
    if (!copy) throw error;
    return {
      studentId: owner.id,
      qrVersion: copy.qrVersion,
      svg: copy.svg,
      source: 'device',
      savedAt: copy.savedAt,
    };
  }
}

const QR_STALE_MS = 5 * 60_000;

/** The family's QR of one student. Refetched when the connection comes back. */
export function useFamilyQr(userId: string, owner: QrOwner | null) {
  return useQuery({
    queryKey: queryKeys.qr.family(userId, owner?.id ?? ''),
    queryFn: ({ signal }) => fetchFamilyQr(userId, owner as QrOwner, signal),
    enabled: owner !== null,
    staleTime: QR_STALE_MS,
    retry: false,
    refetchOnReconnect: 'always',
  });
}

/** Copies kept on this phone (the list of the QR page when the API cannot be reached). */
export function useSavedQrs(userId: string) {
  return useQuery({
    queryKey: queryKeys.qr.saved(userId),
    queryFn: () => listFamilyQrs(userId),
    staleTime: 0,
    gcTime: 0,
  });
}

/**
 * Home, with a connection: leaves the QR of every child on the phone (so it opens at the field
 * without data, even if the family never opened that QR) and drops copies of students the
 * server no longer lists. One request per child every 5 minutes at most.
 */
export function useKeepQrsOnDevice(userId: string, students: readonly QrOwner[] | undefined) {
  const client = useQueryClient();
  useEffect(() => {
    if (!students) return;
    void pruneFamilyQrs(
      userId,
      students.map((s) => s.id),
    );
    for (const owner of students) {
      void client.prefetchQuery({
        queryKey: queryKeys.qr.family(userId, owner.id),
        queryFn: ({ signal }) => fetchFamilyQr(userId, owner, signal),
        staleTime: QR_STALE_MS,
        retry: false,
      });
    }
  }, [client, userId, students]);
}

/** One calendar month of a student's attendance (at most a few dozen records). */
export function useMonthAttendance(studentId: string, month: string) {
  const { from, to } = monthRange(month);
  return useQuery({
    queryKey: queryKeys.portal.month(studentId, month),
    queryFn: ({ signal }) =>
      apiFetch<Page<AttendanceDto>>(
        `/students/${encodeURIComponent(studentId)}/attendance?from=${from}&to=${to}&page=1&pageSize=100`,
        { signal },
      ),
  });
}

/** `GET /guardians/me` (GUARDIAN only). */
export function useMyProfile(enabled = true) {
  return useQuery({
    queryKey: queryKeys.portal.profile,
    queryFn: ({ signal }) => apiFetch<GuardianDto>('/guardians/me', { signal }),
    enabled,
  });
}

/**
 * `PATCH /guardians/me`. Withdrawing the image consent deletes the children's photos that no
 * other guardian authorizes (B6), so students are re-read too.
 */
export function useUpdateMyProfile() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: Partial<GuardianSelfUpdateData>) =>
      apiFetch<GuardianDto>('/guardians/me', { method: 'PATCH', body: input }),
    onSuccess: (guardian) => {
      client.setQueryData(queryKeys.portal.profile, guardian);
      return refreshPeople(client);
    },
  });
}
