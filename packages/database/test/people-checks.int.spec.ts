import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectSqlError, inRollback, pgForTests } from './helpers.js';

const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';

let db: pg.Client;
beforeAll(async () => {
  db = pgForTests();
  await db.connect();
});
afterAll(async () => {
  await db.end();
});

async function site(): Promise<string> {
  const code = `ZB-${Math.floor(Math.random() * 900 + 100)}`;
  const r = await db.query<{ id: string }>(
    `INSERT INTO sites (id, code, name, address, district, updated_at)
     VALUES (gen_random_uuid(), $1, 'B6', 'Av. B6 123', 'San Borja', now()) RETURNING id`,
    [code],
  );
  return r.rows[0]?.id ?? '';
}

const insertStudent = `INSERT INTO students (id, site_id, first_name, last_name, document_type, document_number,
  birth_date, enrollment_date, photo_path, updated_at)
  VALUES ($1, $2, 'B6', 'Alumno', $3, $4, $5, '2026-01-05', $6, now())`;

describe('B6 people checks', () => {
  it('students: document numbers must be normalized letters/digits', async () => {
    await inRollback(db, async () => {
      const s = await site();
      for (const bad of ['ab12345', 'AB-12345', 'AB1']) {
        await expectSqlError(
          db,
          insertStudent,
          [crypto.randomUUID(), s, 'PASSPORT', bad, '2015-01-01', null],
          CHECK_VIOLATION,
        );
      }
    });
  });

  it('students: birth date not before 1950', async () => {
    await inRollback(db, async () => {
      const s = await site();
      await expectSqlError(
        db,
        insertStudent,
        [crypto.randomUUID(), s, 'DNI', '71234567', '1949-12-31', null],
        CHECK_VIOLATION,
      );
    });
  });

  it('students: photo_path must be an object key of the student folder, never a URL', async () => {
    await inRollback(db, async () => {
      const s = await site();
      const id = crypto.randomUUID();
      for (const bad of [
        'https://evil.example/x.jpg',
        `students/${id}/../x.jpg`,
        `students/${id}/${crypto.randomUUID()}.gif`,
      ]) {
        await expectSqlError(
          db,
          insertStudent,
          [id, s, 'DNI', '71234568', '2015-01-01', bad],
          CHECK_VIOLATION,
        );
      }
      await db.query(insertStudent, [
        id,
        s,
        'DNI',
        '71234568',
        '2015-01-01',
        `students/${id}/${crypto.randomUUID()}.webp`,
      ]);
    });
  });

  it('guardians: document numbers must be normalized', async () => {
    await inRollback(db, async () => {
      await expectSqlError(
        db,
        `INSERT INTO guardians (id, first_name, last_name, document_type, document_number, phone, email, updated_at)
         VALUES (gen_random_uuid(), 'G', 'B6', 'OTHER', 'x-12', '987654321', 'g@b6.test', now())`,
        [],
        CHECK_VIOLATION,
      );
    });
  });

  it('student_guardians: only one primary guardian per student', async () => {
    await inRollback(db, async () => {
      const s = await site();
      const st = crypto.randomUUID();
      await db.query(insertStudent, [st, s, 'DNI', '71234569', '2015-01-01', null]);
      const g = async (dni: string) =>
        (
          await db.query<{ id: string }>(
            `INSERT INTO guardians (id, first_name, last_name, document_number, phone, email, updated_at)
             VALUES (gen_random_uuid(), 'G', 'B6', $1, '987654321', $2, now()) RETURNING id`,
            [dni, `g${dni}@b6.test`],
          )
        ).rows[0]?.id;
      const [g1, g2] = [await g('41234561'), await g('41234562')];
      const link = `INSERT INTO student_guardians (student_id, guardian_id, relationship, is_primary)
                    VALUES ($1, $2, 'OTHER', $3)`;
      await db.query(link, [st, g1, true]);
      await expectSqlError(db, link, [st, g2, true], UNIQUE_VIOLATION);
      await db.query(link, [st, g2, false]);
      const n = await db.query(
        `SELECT count(*)::int AS n FROM student_guardians WHERE student_id = $1`,
        [st],
      );
      expect(n.rows[0]?.n).toBe(2);
    });
  });
});
