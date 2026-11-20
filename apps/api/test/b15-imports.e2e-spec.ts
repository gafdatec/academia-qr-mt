import { addDaysIso, limaToday } from '@alq/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type B13Context, b13Setup, b13Teardown } from './support/b13.js';
import { login } from './support/fixtures.js';
import { buildXlsx, excelDate, HEADERS, type TestCell, XLSX_TYPE } from './support/import-xlsx.js';
import { uniqueDni } from './support/people.js';

describe('B15 · bulk load from Excel (e2e)', () => {
  let c: B13Context;
  let site: string;
  const today = limaToday();

  beforeAll(async () => {
    c = await b13Setup();
    site = `E2E ${c.fx.tag} 1`;
  });
  afterAll(() => b13Teardown(c));

  const send = (who: string, path: string, body: Buffer, type = XLSX_TYPE) =>
    c.api.call(who, 'post', path).set('Content-Type', type).send(body);
  const preview = (who: string, body: Buffer) =>
    send(who, '/imports/preview?fileName=alumnos.xlsx', body);
  const load = (who: string, body: Buffer, sha: string) =>
    send(who, `/imports?fileName=alumnos.xlsx&sha256=${sha}`, body);

  const guardianRow = (doc: string, consent: string, last: string): TestCell[] => [
    1,
    'DNI',
    doc,
    `${last} ${c.fx.tag}`,
    'Rosa',
    '987654321',
    `rosa.${doc}@correo.pe`,
    'Jr. Puno 456',
    'Sí',
    consent,
    'No',
  ];
  const studentRow = (
    doc: string,
    guardian: string,
    over: Record<number, TestCell> = {},
  ): TestCell[] => {
    const row: TestCell[] = [
      1,
      site,
      `Quispe ${c.fx.tag}`,
      'Mateo',
      'DNI',
      doc,
      excelDate('2015-04-10'),
      excelDate('2025-02-03'),
      'Sub-10 Carga',
      'Mensualidad Carga',
      null,
      null,
      excelDate(addDaysIso(today, 20)),
      null,
      'No',
      guardian,
      'Madre',
      null,
      null,
      null,
    ];
    for (const [i, v] of Object.entries(over)) row[Number(i)] = v;
    return row;
  };
  const workbook = (guardians: TestCell[][], students: TestCell[][]) =>
    buildXlsx({
      Locales: [[...HEADERS.Locales], [1, site, 'Av. Test 123', 'San Borja']],
      Grupos: [
        [...HEADERS.Grupos],
        [
          1,
          site,
          'Sub-10 Carga',
          'Sub-10',
          2014,
          2016,
          'Luis Mendoza',
          20,
          'Lunes',
          16 / 24,
          17.5 / 24,
          'Cancha 1',
        ],
        [
          2,
          site,
          'Sub-10 Carga',
          null,
          null,
          null,
          null,
          null,
          'Miércoles',
          '16:00',
          '17:30',
          null,
        ],
      ],
      Planes: [
        [...HEADERS.Planes],
        [1, site, 'Mensualidad Carga', 120, 'Cada 30 días desde la inscripción', null, null],
      ],
      Apoderados: [[...HEADERS.Apoderados], ...guardians],
      Alumnos: [[...HEADERS.Alumnos], ...students],
    });

  it('only the system admin may preview, load or list; the body must be an xlsx', async () => {
    const file = workbook([guardianRow(uniqueDni(), 'Sí', 'Rojas')], []);
    for (const who of ['general', 'site']) {
      expect((await preview(who, file)).status).toBe(403);
      expect((await load(who, file, 'a'.repeat(64))).status).toBe(403);
      expect((await c.api.call(who, 'get', '/imports')).status).toBe(403);
    }
    const json = await c.api.call('system', 'post', '/imports/preview').send({ a: 1 });
    expect([json.status, json.body.code]).toEqual([415, 'UNSUPPORTED_MEDIA_TYPE']);
    const csv = await preview('system', Buffer.from('nombre;dni\nAna;12345678'));
    expect([csv.status, csv.body.code, csv.body.errors]).toEqual([
      422,
      'IMPORT_FILE_INVALID',
      [{ path: 'file', message: 'NOT_XLSX' }],
    ]);
    const big = await preview('system', Buffer.alloc(5_000_001, 1));
    expect(big.status).toBe(413);
  });

  it('preview → load: families, groups, plans, enrollments, charges, uniforms; audited; listed', async () => {
    const [g1, g2, g3] = [uniqueDni(), uniqueDni(), uniqueDni()];
    const [s1, s2, s3, s4] = [uniqueDni(), uniqueDni(), uniqueDni(), uniqueDni()];
    const file = workbook(
      [
        guardianRow(g1, 'Sí', 'Rojas'),
        guardianRow(g2, 'No', 'Torres'),
        guardianRow(g3, 'Sí', 'Lopez'),
      ],
      [
        studentRow(s1, g1, { 12: excelDate(today), 13: 45.5, 14: 'Sí', 17: g2, 18: 'Padre' }),
        studentRow(s2, g2, { 3: 'Lucía' }),
        studentRow(s3, '99999999'),
        studentRow(s4, g1, { 7: 'no es fecha' }),
      ],
    );
    const before = await c.fx.db.student.count({ where: { lastName: { contains: c.fx.tag } } });
    const p = await preview('system', file);
    expect(p.status, JSON.stringify(p.body)).toBe(200);
    expect(p.body.summary).toMatchObject({
      sites: { rows: 1, matched: 1 },
      groups: { created: 1, schedules: 2 },
      feePlans: { created: 1 },
      guardians: { rows: 3, created: 2, consentPending: 1, skipped: 1 },
      students: { rows: 4, created: 2, skipped: 2 },
      debts: { count: 1, amount: '45.50' },
      uniformDeliveries: 1,
    });
    expect(p.body.issues).toEqual(
      expect.arrayContaining([
        {
          sheet: 'Alumnos',
          row: 4,
          column: 'DNI apoderado principal',
          level: 'error',
          code: 'GUARDIAN_NOT_FOUND',
        },
        {
          sheet: 'Alumnos',
          row: 5,
          column: 'Fecha de inscripción',
          level: 'error',
          code: 'INVALID_DATE',
        },
        {
          sheet: 'Apoderados',
          row: 3,
          column: 'Autoriza tratamiento de datos Ley 29733',
          level: 'warning',
          code: 'CONSENT_PENDING',
        },
        {
          sheet: 'Apoderados',
          row: 4,
          column: null,
          level: 'warning',
          code: 'GUARDIAN_WITHOUT_CHILDREN',
        },
      ]),
    );
    expect(JSON.stringify(p.body)).not.toContain(s1);
    expect(await c.fx.db.student.count({ where: { lastName: { contains: c.fx.tag } } })).toBe(
      before,
    );

    const wrong = await load('system', file, 'b'.repeat(64));
    expect([wrong.status, wrong.body.code]).toEqual([409, 'IMPORT_PREVIEW_MISMATCH']);
    const done = await load('system', file, p.body.sha256);
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect(done.body).toMatchObject({ fileName: 'alumnos.xlsx', summary: p.body.summary });
    expect(done.body.skipped.map((i: { row: number }) => i.row)).toEqual([4, 5]);

    const st = await c.fx.db.student.findFirstOrThrow({
      where: { documentNumber: s1 },
      include: {
        guardians: { include: { guardian: true } },
        enrollments: { include: { group: { include: { schedules: true } }, feePlan: true } },
        charges: true,
        uniformDeliveries: true,
      },
    });
    expect(st.guardians.map((l) => [l.relationship, l.isPrimary]).sort()).toEqual([
      ['FATHER', false],
      ['MOTHER', true],
    ]);
    const torres = st.guardians.find((l) => l.relationship === 'FATHER')?.guardian;
    expect(torres?.dataConsentAt).toBeNull();
    const e = st.enrollments[0];
    expect([e?.group.coachName, e?.group.schedules.length, e?.feePlan?.amount.toFixed(2)]).toEqual([
      'Luis Mendoza',
      2,
      '120.00',
    ]);
    expect(e?.billingAnchorDate.toISOString().slice(0, 10)).toBe(today);
    expect(st.charges.map((ch) => `${ch.concept}:${ch.amount.toFixed(2)}`).sort()).toEqual([
      'MONTHLY_FEE:120.00',
      'OTHER:45.50',
    ]);
    expect(st.uniformDeliveries).toHaveLength(1);
    // Student 2: next payment in 20 days → no charge issued yet.
    expect(await c.fx.db.charge.count({ where: { student: { documentNumber: s2 } } })).toBe(0);

    const pending = await c.api.call('system', 'get', '/guardians?consent=pending&pageSize=100');
    expect(pending.body.items.map((g: { id: string }) => g.id)).toContain(torres?.id);
    const account = await c.api.call('system', 'post', `/guardians/${torres?.id}/account`);
    expect([account.status, account.body.code]).toEqual([409, 'CONSENT_REQUIRED']);

    const audit = await c.fx.db.auditLog.findFirstOrThrow({
      where: { action: 'IMPORT', entityId: done.body.id },
    });
    expect(JSON.stringify(audit.after)).not.toMatch(new RegExp(`${s1}|${g1}|Rosa|Mateo`));
    const list = await c.api.call('system', 'get', '/imports');
    expect(list.body.items[0]).toMatchObject({
      id: done.body.id,
      createdBy: { id: c.userIds.system },
    });
    expect(list.body.items[0].skipped).toBeUndefined();
    const one = await c.api.call('system', 'get', `/imports/${done.body.id}`);
    expect(one.body.skipped).toHaveLength(2);

    const again = await load('system', file, p.body.sha256);
    expect([again.status, again.body.code]).toEqual([409, 'IMPORT_ALREADY_APPLIED']);

    // Corrected file: the loaded students are skipped, the fixed row is loaded.
    const fixed = workbook(
      [guardianRow(g1, 'Sí', 'Rojas'), guardianRow(g2, 'No', 'Torres')],
      [studentRow(s1, g1), studentRow(s2, g2), studentRow(s4, g1)],
    );
    const p2 = await preview('system', fixed);
    expect(p2.body.summary).toMatchObject({
      students: { created: 1, existing: 2, skipped: 0 },
      guardians: { created: 0, existing: 2 },
      groups: { created: 0, existing: 1 },
      feePlans: { created: 0, existing: 1 },
    });
    expect((await load('system', fixed, p2.body.sha256)).status).toBe(201);
    expect(await c.fx.db.student.count({ where: { documentNumber: s4 } })).toBe(1);

    const nothing = workbook(
      [guardianRow(g1, 'Sí', 'Rojas')],
      [studentRow(s1, g1, { 19: 'otra vez' })],
    );
    const p3 = await preview('system', nothing);
    const none = await load('system', nothing, p3.body.sha256);
    expect([none.status, none.body.code]).toEqual([409, 'IMPORT_NOTHING_TO_LOAD']);
  });

  it('two loads at once are serialized: the same new student is created only once (B15-B BIZ-02)', async () => {
    // Another system admin: the first one used its 5 loads / 15 min above.
    const second = await c.fx.user('system2', 'SYSTEM_ADMIN');
    c.api.sessions.system2 = await login(c.app, second.username);
    const [g, s] = [uniqueDni(), uniqueDni()];
    const a = workbook([guardianRow(g, 'Sí', 'Rojas')], [studentRow(s, g)]);
    const b = workbook([guardianRow(g, 'Sí', 'Rojas')], [studentRow(s, g, { 19: 'otro archivo' })]);
    const [pa, pb] = [await preview('system2', a), await preview('system2', b)];
    const results = await Promise.all([
      load('system2', a, pa.body.sha256),
      load('system2', b, pb.body.sha256),
    ]);
    expect([pa.status, pb.status]).toEqual([200, 200]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)?.body.code).toBe('IMPORT_NOTHING_TO_LOAD');
    expect(await c.fx.db.student.count({ where: { documentNumber: s } })).toBe(1);
    expect(await c.fx.db.guardian.count({ where: { documentNumber: g } })).toBe(1);
  });
});
