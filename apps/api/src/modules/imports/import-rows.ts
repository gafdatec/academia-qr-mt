import {
  type BillingModeName,
  type DocumentTypeName,
  type GuardianRelationshipName,
  IMPORT_BILLING_MODES,
  IMPORT_DOCUMENT_TYPES,
  IMPORT_RELATIONSHIPS,
  IMPORT_WEEKDAYS,
  IMPORT_YES_NO,
  importKey,
  MAX_BIRTH_YEAR,
  MAX_GROUP_CAPACITY,
  MIN_BIRTH_YEAR,
  scheduleDurationOk,
  type WeekdayName,
} from '@alq/shared';
import { type IssueLog, RowReader } from './import-cells.js';
import type { MappedSheet } from './import-columns.js';

/** Typed rows of each sheet. `ok` = the row itself has no error (references not checked yet). */
export interface SiteRow {
  row: number;
  siteKey: string | null;
}

export interface Slot {
  weekday: WeekdayName;
  startTime: string;
  endTime: string;
  location: string | null;
}

export interface GroupRow {
  row: number;
  ok: boolean;
  siteKey: string | null;
  name: string | null;
  category: string | null;
  minYear: number | null;
  maxYear: number | null;
  coach: string | null;
  capacity: number | null;
  slots: Slot[];
}

export interface PlanRow {
  row: number;
  ok: boolean;
  siteKey: string | null;
  name: string | null;
  amount: string | null;
  mode: BillingModeName | null;
  dueDay: number | null;
  description: string | null;
}

export interface GuardianRow {
  row: number;
  ok: boolean;
  docType: DocumentTypeName;
  doc: string | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  notify: boolean;
  dataConsent: boolean;
  imageConsent: boolean;
}

export interface GuardianLink {
  column: 'guardian1' | 'guardian2';
  doc: string;
  relationship: GuardianRelationshipName;
}

export interface StudentRow {
  row: number;
  ok: boolean;
  siteKey: string | null;
  firstName: string | null;
  lastName: string | null;
  docType: DocumentTypeName;
  doc: string | null;
  birthDate: string | null;
  enrollmentDate: string | null;
  groupKey: string | null;
  planKey: string | null;
  discount: string | null;
  discountReason: string | null;
  nextPayment: string | null;
  debt: string | null;
  uniform: boolean;
  guardians: GuardianLink[];
  notes: string | null;
}

const key = (v: string | null) => (v === null ? null : importKey(v));
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseSites(sheet: MappedSheet<'Locales'>, log: IssueLog, d1904: boolean) {
  return sheet.records.map((rec): SiteRow => {
    const r = new RowReader('Locales', rec, log, d1904);
    return { row: rec.row, siteKey: key(r.value('name', true)) };
  });
}

export function parseGroups(sheet: MappedSheet<'Grupos'>, log: IssueLog, d1904: boolean) {
  return sheet.records.map((rec): GroupRow => {
    const r = new RowReader('Grupos', rec, log, d1904);
    const minYear = r.int('minYear', MIN_BIRTH_YEAR, MAX_BIRTH_YEAR);
    const maxYear = r.int('maxYear', MIN_BIRTH_YEAR, MAX_BIRTH_YEAR);
    if (minYear !== null && maxYear !== null && minYear > maxYear)
      r.issue('minYear', 'BIRTH_YEARS_ORDER');
    const dayText = r.value('weekday', true);
    const weekdays: WeekdayName[] = [];
    for (const part of (dayText ?? '').split(/\s*(?:,|;|\/|\sy\s)\s*/)) {
      if (!part) continue;
      const day = IMPORT_WEEKDAYS.get(importKey(part));
      if (day) weekdays.push(day);
      else {
        r.issue('weekday', 'INVALID_OPTION');
        break;
      }
    }
    const startTime = r.time('start', true);
    const endTime = r.time('end', true);
    if (startTime && endTime && !scheduleDurationOk(startTime, endTime)) {
      r.issue('end', 'SCHEDULE_DURATION');
    }
    const location = r.text('location', 1, 80);
    const row: GroupRow = {
      row: rec.row,
      ok: false,
      siteKey: key(r.value('site', true)),
      name: r.text('name', 2, 80, true),
      category: r.text('category', 1, 40),
      minYear,
      maxYear,
      coach: r.text('coach', 2, 120),
      capacity: r.int('capacity', 1, MAX_GROUP_CAPACITY),
      slots:
        startTime && endTime
          ? weekdays.map((weekday) => ({ weekday, startTime, endTime, location }))
          : [],
    };
    row.ok = !log.hasError('Grupos', rec.row);
    return row;
  });
}

export function parsePlans(sheet: MappedSheet<'Planes'>, log: IssueLog, d1904: boolean) {
  return sheet.records.map((rec): PlanRow => {
    const r = new RowReader('Planes', rec, log, d1904);
    const mode = r.option('mode', IMPORT_BILLING_MODES, true);
    const dueDay = r.int('dueDay', 1, 28);
    if (mode && (mode === 'CALENDAR_MONTH') !== (dueDay !== null))
      r.issue('dueDay', 'PLAN_DUE_DAY');
    const amount = r.money('amount', true);
    if (amount === '0.00') r.issue('amount', 'INVALID_MONEY');
    const row: PlanRow = {
      row: rec.row,
      ok: false,
      siteKey: key(r.value('site', true)),
      name: r.text('name', 2, 80, true),
      amount,
      mode,
      dueDay,
      description: r.text('description', 1, 300),
    };
    row.ok = !log.hasError('Planes', rec.row);
    return row;
  });
}

export function parseGuardians(sheet: MappedSheet<'Apoderados'>, log: IssueLog, d1904: boolean) {
  return sheet.records.map((rec): GuardianRow => {
    const r = new RowReader('Apoderados', rec, log, d1904);
    const docType = r.option('docType', IMPORT_DOCUMENT_TYPES, true) ?? 'DNI';
    const phoneText = r.value('phone', true)?.replace(/[\s-]/g, '').replace(/^\+51/, '') ?? null;
    if (phoneText !== null && !/^\+?[0-9]{6,15}$/.test(phoneText))
      r.issue('phone', 'INVALID_PHONE');
    const emailText = r.value('email', true)?.toLowerCase() ?? null;
    if (emailText !== null && (emailText.length > 160 || !EMAIL.test(emailText))) {
      r.issue('email', 'INVALID_EMAIL');
    }
    let address = r.value('address');
    if (address !== null && (address.length < 5 || address.length > 200)) {
      r.issue('address', 'ADDRESS_IGNORED', 'warning');
      address = null;
    }
    const dataConsent = r.option('dataConsent', IMPORT_YES_NO) === 'yes';
    if (!dataConsent) r.issue('dataConsent', 'CONSENT_PENDING', 'warning');
    const row: GuardianRow = {
      row: rec.row,
      ok: false,
      docType,
      doc: r.document('doc', docType),
      firstName: r.text('firstName', 2, 80, true),
      lastName: r.text('lastName', 2, 80, true),
      phone: phoneText,
      email: emailText,
      address,
      notify: r.option('notify', IMPORT_YES_NO) !== 'no',
      dataConsent,
      imageConsent: r.option('imageConsent', IMPORT_YES_NO) === 'yes',
    };
    row.ok = !log.hasError('Apoderados', rec.row);
    return row;
  });
}

export function parseStudents(sheet: MappedSheet<'Alumnos'>, log: IssueLog, d1904: boolean) {
  return sheet.records.map((rec): StudentRow => {
    const r = new RowReader('Alumnos', rec, log, d1904);
    const docType = r.option('docType', IMPORT_DOCUMENT_TYPES, true) ?? 'DNI';
    const guardians: GuardianLink[] = [];
    for (const [column, rel] of [
      ['guardian1', 'relationship1'],
      ['guardian2', 'relationship2'],
    ] as const) {
      const required = column === 'guardian1';
      const doc =
        r
          .value(column, required)
          ?.replace(/[.\s-]/g, '')
          .toUpperCase() ?? null;
      const relationship = r.option(rel, IMPORT_RELATIONSHIPS, required || doc !== null);
      if (doc !== null && !/^[A-Z0-9]{4,20}$/.test(doc)) r.issue(column, 'INVALID_DOCUMENT');
      else if (doc !== null && relationship) guardians.push({ column, doc, relationship });
    }
    if (guardians.length === 2 && guardians[0]?.doc === guardians[1]?.doc) {
      r.issue('guardian2', 'SAME_GUARDIAN_TWICE');
    }
    const row: StudentRow = {
      row: rec.row,
      ok: false,
      siteKey: key(r.value('site', true)),
      firstName: r.text('firstName', 2, 80, true),
      lastName: r.text('lastName', 2, 80, true),
      docType,
      doc: r.document('doc', docType),
      birthDate: r.date('birthDate', true),
      enrollmentDate: r.date('enrollmentDate', true),
      groupKey: key(r.value('group', true)),
      planKey: key(r.value('plan')),
      discount: r.money('discount'),
      discountReason: r.text('discountReason', 3, 200),
      nextPayment: r.date('nextPayment'),
      debt: r.money('debt'),
      uniform: r.option('uniform', IMPORT_YES_NO) === 'yes',
      guardians,
      notes: r.text('notes', 1, 1000),
    };
    if (row.discount === '0.00') row.discount = null;
    if (row.debt === '0.00') row.debt = null;
    row.ok = !log.hasError('Alumnos', rec.row);
    return row;
  });
}
