import type { Logger } from '@nestjs/common';

/** One warning per operation and interval: a Redis outage must not flood the Railway logs. */
export const CACHE_WARN_INTERVAL_MS = 60_000;

interface Slot {
  lastAt: number;
  suppressed: number;
}

/**
 * B20 (audit B17-A MEDIO-02): cache errors were swallowed silently. This logs them with the
 * error class and code only — never the message, the key value or the cached data — at most
 * once per `intervalMs` for each operation, and reports how many were skipped in between.
 */
export class ThrottledWarn {
  private readonly slots = new Map<string, Slot>();

  constructor(
    private readonly logger: Pick<Logger, 'warn'>,
    private readonly what: string,
    private readonly now: () => number = Date.now,
    private readonly intervalMs = CACHE_WARN_INTERVAL_MS,
  ) {}

  /** `consequence` says what the request does instead (e.g. "read Postgres"). */
  warn(operation: string, error: unknown, consequence: string): void {
    const now = this.now();
    const slot = this.slots.get(operation);
    if (slot && now - slot.lastAt < this.intervalMs) {
      slot.suppressed += 1;
      return;
    }
    const skipped = slot?.suppressed ?? 0;
    this.slots.set(operation, { lastAt: now, suppressed: 0 });
    const more = skipped > 0 ? `; ${skipped} similar error(s) skipped` : '';
    this.logger.warn(
      `${this.what} ${operation} failed (${describeError(error)}): ${consequence}${more}`,
    );
  }
}

/** `Name:CODE` of an error, safe to log (no message: it may echo data). */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return 'non-error';
  const code = (error as { code?: unknown }).code;
  return `${error.name}:${typeof code === 'string' ? code : 'n/a'}`;
}
