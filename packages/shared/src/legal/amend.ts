import type { LegalTemplate } from './types.js';

/** Exact text of the previous version → its replacement. */
export type LegalEdit = readonly [from: string, to: string];

/**
 * A new version of a legal document = the frozen previous body with exact replacements, so the
 * lawyer reads only what changed. A text that is not there exactly once throws at import.
 */
export function amendLegal(
  base: LegalTemplate,
  version: string,
  effectiveFrom: string,
  changes: readonly string[],
  edits: readonly LegalEdit[],
): LegalTemplate {
  let body = base.body;
  for (const [from, to] of edits) {
    const at = body.indexOf(from);
    if (at < 0 || body.indexOf(from, at + 1) >= 0) {
      throw new Error(
        `${base.id} ${version}: the text to replace must appear once: ${from.slice(0, 60)}`,
      );
    }
    body = body.slice(0, at) + to + body.slice(at + from.length);
  }
  return { ...base, version, effectiveFrom, changes, body };
}
