// B34 · Receipt numbers in date order per site (`LIM-01-000001`, ...), as the cash desk would
// have issued them, and each site's `receipt` sequence set to its last number. The showcase
// writes temporary numbers; the base demo seed's payments are renumbered together with them.
import type { Tx } from '../types.js';

export async function renumberReceipts(tx: Tx): Promise<void> {
  // Two steps so no intermediate value collides with the unique index.
  await tx.$executeRaw`
    UPDATE payments p SET receipt_number = 'T-' || r.n
    FROM (SELECT id, row_number() OVER (ORDER BY id) AS n FROM payments) r
    WHERE r.id = p.id`;
  await tx.$executeRaw`
    UPDATE payments p SET receipt_number = r.code || '-' || lpad(r.n::text, 6, '0')
    FROM (
      SELECT p2.id, s.code,
             row_number() OVER (PARTITION BY p2.site_id ORDER BY p2.paid_at, p2.id) AS n
      FROM payments p2 JOIN sites s ON s.id = p2.site_id
    ) r
    WHERE r.id = p.id`;
  await tx.$executeRaw`
    INSERT INTO sequences (site_id, name, value)
    SELECT site_id, 'receipt', count(*)::int FROM payments GROUP BY site_id
    ON CONFLICT (site_id, name) DO UPDATE SET value = EXCLUDED.value`;
}
