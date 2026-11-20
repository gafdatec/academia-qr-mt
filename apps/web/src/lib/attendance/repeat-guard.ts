/**
 * F21 · the same QR read again. Right after any answer the same text is ignored for a moment
 * (the student is still holding it up). After a reading that was recorded (or was already
 * recorded), the same code within 30 s shows ONE local "Ya leído hace N s" notice with no
 * request; later repeats in that window are ignored. After 30 s it goes to the API again.
 * Pure: unit-tested.
 */
export const REPEAT_SILENT_MS = 2000;
export const REPEAT_NOTICE_MS = 30_000;

export type RepeatDecision =
  | { action: 'read' }
  | { action: 'ignore' }
  | { action: 'notice'; seconds: number; name: string | null };

interface Last {
  text: string;
  at: number;
  /** Recorded or already recorded: repeats get the local notice. */
  done: boolean;
  name: string | null;
  noticed: boolean;
}

export interface RepeatGuard {
  check(text: string, now: number): RepeatDecision;
  /** Called with the reading time once the scanner has an answer for `text`. */
  answered(text: string, at: number, done: boolean, name: string | null): void;
  clear(): void;
}

export function createRepeatGuard(): RepeatGuard {
  let last: Last | null = null;
  return {
    check(text, now) {
      if (!last || last.text !== text) return { action: 'read' };
      const age = now - last.at;
      if (age < REPEAT_SILENT_MS) return { action: 'ignore' };
      if (!last.done || age >= REPEAT_NOTICE_MS) return { action: 'read' };
      if (last.noticed) return { action: 'ignore' };
      last.noticed = true;
      return { action: 'notice', seconds: Math.max(1, Math.round(age / 1000)), name: last.name };
    },
    answered(text, at, done, name) {
      last = { text, at, done, name, noticed: false };
    },
    clear() {
      last = null;
    },
  };
}
