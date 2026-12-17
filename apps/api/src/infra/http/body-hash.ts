import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

const HASH = Symbol('alq.bodySha256');
type Hashed = IncomingMessage & { [HASH]?: string };

const sha256 = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
const EMPTY = sha256('');

/**
 * PB14 · `verify` of the body parsers: the signature of the Panel covers the exact bytes it sent,
 * which are gone once the JSON is parsed. Only for its routes: nobody else needs it.
 */
function keepBodyHash(req: IncomingMessage, _res: ServerResponse, bytes: Buffer): void {
  if (req.url?.includes('/provisioning/')) (req as Hashed)[HASH] = sha256(bytes);
}

/** SHA-256 of the body received; null = it came with a body that no parser read. */
export function bodySha256(req: IncomingMessage): string | null {
  const hash = (req as Hashed)[HASH];
  if (hash) return hash;
  const empty =
    !req.headers['transfer-encoding'] && Number(req.headers['content-length'] ?? 0) === 0;
  return empty ? EMPTY : null;
}

/**
 * Options of `useBodyParser` with {@link keepBodyHash}. Nest hands them to body-parser untouched,
 * but its types leave `verify` out (it uses it itself for `rawBody`, which is off here).
 */
export const withBodyHash = <T extends object>(options: T): T =>
  Object.assign(options, { verify: keepBodyHash });
