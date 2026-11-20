import { randomBytes } from 'node:crypto';
import { addDaysIso, limaInstant, limaToday, weekdayOf } from '@alq/shared';
import type { Response } from 'supertest';
import type { Fixtures } from './fixtures.js';

/** B12 e2e: rows written straight to the database to get fixed numbers in reads. */

/** The most recent Monday strictly before today (Lima): inside the dashboard's range. */
export function lastMonday(): string {
  let d = addDaysIso(limaToday(), -1);
  while (weekdayOf(d) !== 'MONDAY') d = addDaysIso(d, -1);
  return d;
}

export async function addAttendance(
  fx: Fixtures,
  row: { studentId: string; siteId: string; groupId: string; date: string; status: string },
  time = '16:05',
): Promise<void> {
  await fx.db.attendance.create({
    data: {
      studentId: row.studentId,
      siteId: row.siteId,
      groupId: row.groupId,
      sessionDate: new Date(`${row.date}T00:00:00Z`),
      checkedInAt: limaInstant(row.date, time),
      status: row.status as 'PRESENT',
      method: 'MANUAL',
      notes: 'e2e b12',
    },
  });
}

/** Open manual charge (concept OTHER, no enrollment). */
export async function addCharge(
  fx: Fixtures,
  row: { studentId: string; siteId: string; amount: string; dueDate: string },
): Promise<void> {
  await fx.db.charge.create({
    data: {
      studentId: row.studentId,
      siteId: row.siteId,
      concept: 'OTHER',
      description: 'Cargo e2e b12',
      amount: row.amount,
      dueDate: new Date(`${row.dueDate}T00:00:00Z`),
    },
  });
}

export async function addPayment(
  fx: Fixtures,
  row: {
    studentId: string;
    siteId: string;
    amount: string;
    paidAt: Date;
    registeredById: string;
    method?: 'CASH' | 'YAPE';
    voided?: boolean;
    operationNumber?: string;
  },
): Promise<string> {
  const receipt = `E2E-${randomBytes(6).toString('hex')}`;
  await fx.db.payment.create({
    data: {
      studentId: row.studentId,
      siteId: row.siteId,
      receiptNumber: receipt,
      amount: row.amount,
      method: row.method ?? 'CASH',
      operationNumber: row.operationNumber ?? null,
      paidAt: row.paidAt,
      registeredById: row.registeredById,
      status: row.voided ? 'VOIDED' : 'VALID',
      voidedAt: row.voided ? new Date() : null,
      voidReason: row.voided ? 'Error de registro e2e' : null,
    },
  });
  return receipt;
}

/** Supertest parser that keeps the raw bytes of a download. */
export function binary(res: Response, done: (err: Error | null, body: Buffer) => void): void {
  // At runtime superagent hands the Node response stream to custom parsers.
  const stream = res as unknown as NodeJS.ReadableStream;
  const chunks: Buffer[] = [];
  stream.on('data', (c: Buffer) => chunks.push(c));
  stream.on('end', () => done(null, Buffer.concat(chunks)));
}

/** Minimal CSV reader for the B12 exports (`;`, CRLF, quotes doubled). Drops the BOM. */
export function readCsv(body: Buffer): string[][] {
  const text = body.toString('utf8').replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ';') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && text[i + 1] === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else cell += ch;
  }
  return rows;
}
