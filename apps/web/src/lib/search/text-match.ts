/**
 * Accent- and case-insensitive text helpers. The server ranks the smart search (B12, pg_trgm +
 * unaccent); the web uses these to highlight matches and to search the offline roster.
 */

/** Lowercase without diacritics ("Pérez" → "perez", "Ñahui" → "nahui"). */
export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase();
}

/** Words of a query (letters/digits only), at most 6 so a pasted paragraph stays cheap. */
export function queryTokens(query: string): string[] {
  return normalizeText(query)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 6);
}

export interface Segment {
  text: string;
  match: boolean;
}

/**
 * Splits `text` into plain and matching segments for every query token (accent-insensitive),
 * so the UI can wrap matches in <mark> without injecting HTML.
 */
export function highlightSegments(text: string, query: string): Segment[] {
  const tokens = queryTokens(query);
  if (tokens.length === 0 || text.length === 0) return [{ text, match: false }];
  // Normalize char by char so indexes map back to the original string.
  const chars = Array.from(text);
  const normalized: string[] = [];
  const owner: number[] = [];
  chars.forEach((char, index) => {
    for (const piece of normalizeText(char)) {
      normalized.push(piece);
      owner.push(index);
    }
  });
  const haystack = normalized.join('');
  const marked = new Array<boolean>(chars.length).fill(false);
  for (const token of tokens) {
    let from = haystack.indexOf(token);
    while (from !== -1) {
      for (let i = from; i < from + token.length; i += 1) marked[owner[i] ?? 0] = true;
      from = haystack.indexOf(token, from + token.length);
    }
  }
  const segments: Segment[] = [];
  chars.forEach((char, index) => {
    const match = marked[index] ?? false;
    const last = segments.at(-1);
    if (last && last.match === match) last.text += char;
    else segments.push({ text: char, match });
  });
  return segments;
}
