import pg from 'pg';

/** Test cleanup as the owner: every row of the academy (append-only included), then the academy. */
export async function dropAcademy(owner: pg.Client, academyId: string): Promise<void> {
  const { rows } = await owner.query<{ t: string }>(
    `SELECT c.relname AS t FROM pg_class c
     JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'academy_id' AND NOT a.attisdropped
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'`,
  );
  await owner.query('BEGIN');
  try {
    await owner.query(`SET LOCAL session_replication_role = replica`);
    for (const { t } of rows) {
      await owner.query(`DELETE FROM public.${pg.escapeIdentifier(t)} WHERE academy_id = $1`, [
        academyId,
      ]);
    }
    await owner.query(`DELETE FROM academies WHERE id = $1`, [academyId]);
    await owner.query('COMMIT');
  } catch (error) {
    await owner.query('ROLLBACK');
    throw error;
  }
}

/** A second academy for one e2e file, created by the owner (the API has no grant for it). */
export async function createAcademy(
  owner: pg.Client,
  slug: string,
  fields: Record<string, unknown> = {},
): Promise<string> {
  const names = Object.keys(fields);
  const { rows } = await owner.query<{ id: string }>(
    `INSERT INTO academies (id, slug, name, updated_at${names.map((n) => `, ${pg.escapeIdentifier(n)}`).join('')})
     VALUES (gen_random_uuid(), $1, $2, now()${names.map((_, i) => `, $${i + 3}`).join('')}) RETURNING id`,
    [slug, `Academia ${slug}`, ...Object.values(fields)],
  );
  return rows[0]?.id as string;
}
