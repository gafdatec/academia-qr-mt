/** Academy of nobody in a pool; the API leaves it out of the list of the Panel (@alq/shared). */
export const POOL_RESERVED_SLUG = 'pool-interno';

// B42 · pool: the B38 migration always creates one academy (`academia`). In a new pool it is
// nobody's, and it would answer at academia.<domain>: it is closed (DELETING: 404, no jobs, no
// emails) under another slug. It stays on purpose: with it, a pool never has a single academy, so
// `alq_current_academy()` can never guess one for a query without its setting (42501 instead).
// Only an academy without people is touched. Returns 'set' | 'unchanged'.
export async function reservePoolAcademy(client) {
  const { rowCount } = await client.query(
    `UPDATE public.academies a
        SET slug = $1, name = 'Reserva interna del pool', status = 'DELETING',
            suspended_at = NULL, updated_at = now()
      WHERE a.slug = 'academia'
        AND (SELECT count(*) FROM public.academies) = 1
        AND NOT EXISTS (SELECT 1 FROM public.users u WHERE u.academy_id = a.id)
        AND NOT EXISTS (SELECT 1 FROM public.students s WHERE s.academy_id = a.id)`,
    [POOL_RESERVED_SLUG],
  );
  return rowCount ? 'set' : 'unchanged';
}

// B40 · dedicated installation: the provisional slug of the B38 migration (`academia`) becomes
// INSTANCE_ID, its real subdomain. Runs in deploy-db.mjs as the database owner (the API has no
// write grant on academies). Never touches a pool (two or more academies) nor a slug already set.
// Returns 'set' | 'unchanged' | 'invalid' (an INSTANCE_ID that cannot be a subdomain: longer than
// 40 or reserved, like `demo`; the API then keeps finding the academy by the provisional slug).
export async function setDeploymentSlug(client, instanceId) {
  try {
    const { rowCount } = await client.query(
      `UPDATE public.academies SET slug = $1, updated_at = now()
       WHERE slug = 'academia' AND (SELECT count(*) FROM public.academies) = 1`,
      [instanceId],
    );
    return rowCount ? 'set' : 'unchanged';
  } catch (error) {
    // 23514 = CHECK (format, reserved names), 22001 = longer than the column
    if (error?.code === '23514' || error?.code === '22001') return 'invalid';
    throw error;
  }
}
