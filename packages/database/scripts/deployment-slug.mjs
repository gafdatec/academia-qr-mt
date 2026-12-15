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
