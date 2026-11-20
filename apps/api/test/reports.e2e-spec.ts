import { addDaysIso, limaInstant, limaToday } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Enrolled, enrolledStudent } from './support/attendance.js';
import { cleanupCatalog, createPlan, enroll } from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import {
  addAttendance,
  addCharge,
  addPayment,
  binary,
  lastMonday,
  readCsv,
} from './support/insights.js';
import { Api, cleanupPeople } from './support/people.js';

const peru = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** B12 · GET /reports/*: the four reports in CSV and XLSX with fixed data. */
describe('Reports and exports (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let s1: string;
  let a1: Enrolled;
  let a2: Enrolled;
  let p1: Enrolled;
  let f1: Enrolled;
  const day = lastMonday();
  const from = addDaysIso(day, -7);

  const get = (path: string, who = 'site') => api.call(who, 'get', path).buffer(true).parse(binary);
  const name = () => `S ${fx.tag}, Alumno`;
  const rowOf = (rows: string[][], e: Enrolled) =>
    rows.find((r) => r.includes(e.student.documentNumber));

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    s1 = await fx.site(1);
    const site = await fx.user('site', 'SITE_ADMIN', { sites: [s1] });
    api.sessions.site = await login(app, site.username);
    a1 = await enrolledStudent(api, fx, 'site');
    a2 = await enrolledStudent(api, fx, 'site', undefined, a1.group);
    p1 = await enrolledStudent(api, fx, 'site', { startTime: '19:00', endTime: '20:00' });
    await fx.db.enrollment.update({ where: { id: p1.enrollmentId }, data: { status: 'PAUSED' } });
    f1 = await enrolledStudent(api, fx, 'site', { startTime: '18:00', endTime: '19:00' });
    await fx.db.enrollment.update({
      where: { id: f1.enrollmentId },
      data: { status: 'ENDED', endDate: new Date(`${limaToday()}T00:00:00Z`) },
    });
    const plan = await createPlan(api, 'site', undefined, { amount: '120.00' });
    await enroll(api, 'site', undefined, {
      studentId: f1.student.id,
      groupId: f1.group.id,
      startDate: limaToday(),
      feePlanId: plan.id,
      discountPercent: 10,
      discountReason: 'Hermanos e2e',
    });

    const g = a1.group.id;
    const att = (e: Enrolled, date: string, status: string) =>
      addAttendance(fx, { studentId: e.student.id, siteId: s1, groupId: g, date, status });
    await att(a1, from, 'PRESENT');
    await att(a1, day, 'PRESENT');
    await att(a2, day, 'LATE');
    await addCharge(fx, {
      studentId: a1.student.id,
      siteId: s1,
      amount: '100.00',
      dueDate: addDaysIso(day, -10),
    });
    const pay = { siteId: s1, registeredById: site.id, studentId: a1.student.id };
    await addPayment(fx, { ...pay, amount: '50.00', paidAt: limaInstant(day, '12:00') });
    await addPayment(fx, {
      ...pay,
      amount: '20.00',
      method: 'YAPE',
      paidAt: limaInstant(day, '13:00'),
      voided: true,
    });
    await addPayment(fx, {
      ...pay,
      amount: '30.00',
      method: 'YAPE',
      operationNumber: '=1+2',
      paidAt: limaInstant(addDaysIso(day, -1), '09:15'),
    });
  });
  afterAll(async () => {
    await cleanupCatalog(fx);
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  it('student roster CSV: download headers, full staff data, never the guardian email', async () => {
    const res = await get('/reports/students?format=csv');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toBe(
      `attachment; filename="padron-alumnos-${limaToday()}.csv"`,
    );
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.body as Buffer;
    expect(body.subarray(0, 3).toString('hex')).toBe('efbbbf');
    const rows = readCsv(body);
    expect(rows[0]).toEqual([
      'Local',
      'Alumno',
      'DNI',
      'Nacimiento',
      'Grupo',
      'Estado',
      'Apoderado principal',
      'Celular',
      'Inicio de matrícula',
      'Estado de matrícula',
      'Plan',
      'Mensualidad',
      'Descuento',
      'Neto',
      'Próximo vencimiento',
      'Estado de pago',
      'Deuda vencida',
      'Uniforme',
      'Descanso hasta',
    ]);
    const r1 = rowOf(rows, a1);
    expect(r1?.slice(0, 10)).toEqual([
      `E2E ${fx.tag} 1`,
      name(),
      a1.student.documentNumber,
      '15/06/2015',
      a1.group.name,
      'Activo',
      `G ${fx.tag}, Apoderado`,
      '987654321',
      peru(addDaysIso(limaToday(), -30)),
      'Activa',
    ]);
    expect(r1?.slice(15)).toEqual(['Vencido', '100.00', '', '']); // B13: uniform, leave
    const pr = rowOf(rows, p1);
    expect(pr?.[9]).toBe('Pausada');
    const fr = rowOf(rows, f1);
    expect(fr?.slice(10, 14)).toEqual([expect.any(String), '120.00', '12.00', '108.00']);
    const email = a1.student.guardians[0]?.email ?? 'none';
    expect(body.toString('utf8')).not.toContain(email);
  });

  it('student roster XLSX with a group filter: valid workbook, only that group', async () => {
    const res = await get(`/reports/students?format=xlsx&groupId=${a1.group.id}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    const files = unzipSync(new Uint8Array(res.body as Buffer));
    expect(strFromU8(files['xl/workbook.xml'] ?? new Uint8Array())).toContain('name="Alumnos"');
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml'] ?? new Uint8Array());
    expect(sheet).toContain(a1.student.documentNumber);
    expect(sheet).toContain(a2.student.documentNumber);
    expect(sheet).not.toContain(p1.student.documentNumber);
    expect(sheet).not.toContain('<f>');
  });

  it('attendance detail and summary (expected sessions, %, paused blank)', async () => {
    const detail = readCsv(
      (await get(`/reports/attendance?format=csv&from=${from}&to=${day}`)).body,
    );
    expect(detail[0]).toEqual([
      'Fecha',
      'Local',
      'Grupo',
      'Alumno',
      'DNI',
      'Hora',
      'Estado',
      'Forma',
    ]);
    const mine = detail.filter((r) => r[4] === a1.student.documentNumber);
    expect(mine.map((r) => [r[0], r[5], r[6], r[7]])).toEqual([
      [peru(from), '16:05', 'Presente', 'Manual'],
      [peru(day), '16:05', 'Presente', 'Manual'],
    ]);
    const res = await get(`/reports/attendance?format=csv&view=summary&from=${from}&to=${day}`);
    expect(res.headers['content-disposition']).toBe(
      `attachment; filename="asistencia-resumen-${from}_${day}.csv"`,
    );
    const sum = readCsv(res.body);
    expect(sum[0]).toEqual([
      'Local',
      'Alumno',
      'DNI',
      'Grupo',
      'Esperadas',
      'Asistencias',
      'Presentes',
      'Tardanzas',
      '% asistencia',
    ]);
    expect(rowOf(sum, a1)?.slice(4)).toEqual(['2', '2', '2', '0', '100.0%']);
    expect(rowOf(sum, a2)?.slice(4)).toEqual(['2', '1', '0', '1', '50.0%']);
    expect(rowOf(sum, p1)?.slice(4)).toEqual(['', '0', '0', '0', '']);
  });

  it('payments (cash): VALID only by default, formulas neutralized, XLSX summary sheet', async () => {
    const res = await get(`/reports/payments?format=csv&from=${from}&to=${day}`);
    expect(res.headers['content-disposition']).toBe(
      `attachment; filename="pagos-${from}_${day}.csv"`,
    );
    const rows = readCsv(res.body);
    const mine = rows.filter((r) => r[4] === a1.student.documentNumber);
    expect(mine.map((r) => [r[0], r[5], r[6], r[7], r[8]])).toEqual([
      [`${peru(addDaysIso(day, -1))} 09:15`, 'Yape', "'=1+2", '30.00', 'Válido'],
      [`${peru(day)} 12:00`, 'Efectivo', '', '50.00', 'Válido'],
    ]);
    expect(mine[0]?.[9]).toBe('E2E site');

    const withVoided = readCsv(
      (await get(`/reports/payments?format=csv&from=${day}&to=${day}&includeVoided=true`)).body,
    );
    const voided = withVoided.find((r) => r[8] === 'Anulado' && r[4] === a1.student.documentNumber);
    expect(voided?.[10]).toBe('Error de registro e2e');

    const xlsx = await get(
      `/reports/payments?format=xlsx&from=${from}&to=${day}&method=YAPE&includeVoided=true`,
    );
    const files = unzipSync(new Uint8Array(xlsx.body as Buffer));
    expect(strFromU8(files['xl/workbook.xml'] ?? new Uint8Array())).toContain('name="Resumen"');
    const summary = strFromU8(files['xl/worksheets/sheet2.xml'] ?? new Uint8Array());
    expect(summary).toContain('>Yape<');
    expect(summary).toContain('<v>30</v>');
    expect(summary).toContain('Anulados (no suman)');
    expect(summary).not.toContain('Efectivo');
  });

  it('overdue list: amount, oldest due date, days late and primary guardian', async () => {
    const res = await get('/reports/overdue?format=csv');
    expect(res.headers['content-disposition']).toBe(
      `attachment; filename="morosidad-${limaToday()}.csv"`,
    );
    const rows = readCsv(res.body);
    expect(rows[0]?.[5]).toBe('Monto vencido');
    const days = Math.round(
      (Date.parse(limaToday()) - Date.parse(addDaysIso(day, -10))) / 86_400_000,
    );
    expect(rowOf(rows, a1)?.slice(3)).toEqual([
      a1.group.name,
      '1',
      '100.00',
      peru(addDaysIso(day, -10)),
      String(days),
      `G ${fx.tag}, Apoderado`,
      '987654321',
    ]);
    expect(rowOf(rows, a2)).toBeUndefined();
  });
});
