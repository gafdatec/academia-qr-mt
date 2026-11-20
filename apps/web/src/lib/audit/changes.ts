/** One field of an audit entry: its value before and after (`undefined` = absent). */
export interface AuditChange {
  key: string;
  before: unknown;
  after: unknown;
  changed: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** One level of nesting is opened (`filters.from`); deeper values stay as one cell. */
function flatten(value: unknown): Map<string, unknown> {
  const out = new Map<string, unknown>();
  if (value === null || value === undefined) return out;
  if (!isRecord(value)) {
    out.set('valor', value);
    return out;
  }
  for (const [key, v] of Object.entries(value)) {
    if (isRecord(v) && Object.keys(v).length > 0) {
      for (const [inner, w] of Object.entries(v)) out.set(`${key}.${inner}`, w);
    } else {
      out.set(key, v);
    }
  }
  return out;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Fields of a `before` / `after` pair, in the order they appear (before first). `changed` is
 * true when the value differs or exists on one side only.
 */
export function auditChanges(before: unknown, after: unknown): AuditChange[] {
  const b = flatten(before);
  const a = flatten(after);
  const keys = [...new Set([...b.keys(), ...a.keys()])];
  return keys.map((key) => {
    const vb = b.get(key);
    const va = a.get(key);
    return { key, before: vb, after: va, changed: !(b.has(key) && a.has(key) && same(vb, va)) };
  });
}
