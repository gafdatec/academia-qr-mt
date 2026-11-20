/**
 * Linear scanner for the flat SpreadsheetML parts (B15-B PARSE-03): finds the elements with a
 * given local name (any namespace prefix) using `indexOf`, so the work is proportional to the
 * size of the text whatever it contains. A start tag that never closes, or a start tag longer
 * than `MAX_TAG`, makes the part invalid (`XmlScanError`) instead of being searched again and
 * again (regular expressions with lazy bodies were quadratic on unclosed tags).
 */
export const MAX_TAG = 4_096;

export class XmlScanError extends Error {
  constructor() {
    super('xml: malformed part');
    this.name = 'XmlScanError';
  }
}

export interface XmlElement {
  /** Text between the element name and `>` (attributes), without the closing `/`. */
  attrs: string;
  /** Inner text; null for an empty element (`<c r="A1"/>`). */
  body: string | null;
  start: number;
  end: number;
}

const MAX_NAME = 64;
const isNameEnd = (ch: string | undefined) =>
  ch === undefined ||
  ch === '>' ||
  ch === '/' ||
  ch === '<' ||
  ch === ' ' ||
  ch === '\t' ||
  ch === '\n' ||
  ch === '\r';

/** Every `<name …>…</name>` / `<name …/>` (or `<p:name>`) of `xml`, in order, not nested. */
export function* elements(xml: string, name: string): Generator<XmlElement> {
  let pos = 0;
  for (;;) {
    const lt = xml.indexOf('<', pos);
    if (lt < 0) return;
    let i = lt + 1;
    while (i < xml.length && i - lt <= MAX_NAME && !isNameEnd(xml[i])) i++;
    const qname = xml.slice(lt + 1, i);
    const local = qname.slice(qname.indexOf(':') + 1);
    if (local !== name) {
      pos = lt + 1;
      continue;
    }
    const gt = xml.indexOf('>', i);
    if (gt < 0 || gt - lt > MAX_TAG) throw new XmlScanError();
    if (xml[gt - 1] === '/') {
      yield { attrs: xml.slice(i, gt - 1), body: null, start: lt, end: gt + 1 };
      pos = gt + 1;
      continue;
    }
    const closing = `</${qname}`;
    const close = xml.indexOf(closing, gt + 1);
    if (close < 0) throw new XmlScanError();
    const closeGt = xml.indexOf('>', close + closing.length);
    if (closeGt < 0) throw new XmlScanError();
    yield { attrs: xml.slice(i, gt), body: xml.slice(gt + 1, close), start: lt, end: closeGt + 1 };
    pos = closeGt + 1;
  }
}

const isSpace = (ch: string | undefined) => ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';

/**
 * Value of an attribute (`name="v"` or `name='v'`), raw (not entity-decoded). A name starting
 * with `:` matches any namespace prefix (`:id` finds `r:id`).
 */
export function attribute(attrs: string, name: string): string | null {
  const anyPrefix = name.startsWith(':');
  let from = 0;
  for (;;) {
    const at = attrs.indexOf(name, from);
    if (at < 0) return null;
    from = at + 1;
    const before = attrs[at - 1];
    if (anyPrefix ? at === 0 || isSpace(before) : at > 0 && !isSpace(before)) continue;
    let i = at + name.length;
    while (attrs[i] === ' ') i++;
    if (attrs[i] !== '=') continue;
    i++;
    while (attrs[i] === ' ') i++;
    const quote = attrs[i];
    if (quote !== '"' && quote !== "'") continue;
    const close = attrs.indexOf(quote, i + 1);
    if (close < 0) return null;
    return attrs.slice(i + 1, close);
  }
}
