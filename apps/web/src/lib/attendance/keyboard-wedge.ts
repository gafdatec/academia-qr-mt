import type { LocalRefusal } from './local-check';

/**
 * F21 · USB / Bluetooth QR readers in keyboard mode (HID "keyboard wedge"): they type the code
 * very fast and press Enter (or Tab). A person typing is far slower, so only a fast burst of at
 * least `minLength` characters counts as a reading. Pure: unit-tested.
 */
export interface WedgeOptions {
  /** Longest pause between two characters of one reading. */
  maxGapMs?: number;
  minLength?: number;
  maxLength?: number;
  /** Longest pause inside an academy code that is still the same reading (busy page). */
  stallMs?: number;
  /** Pauses of that kind accepted in one reading. */
  maxStalls?: number;
}

export const WEDGE_MAX_GAP_MS = 50;
export const WEDGE_MIN_LENGTH = 20;
export const WEDGE_MAX_LENGTH = 512;
/**
 * F24 · while the scanner opens it saves the offline copy (device, roster, IndexedDB): the
 * page can stop handling keys for a moment and the reader's keys arrive late. A pause up to
 * this long, inside a text that starts like an academy code, does not cut the reading.
 */
export const WEDGE_STALL_MS = 1000;
export const WEDGE_MAX_STALLS = 3;

/** B8: ALQR1 (dedicated installation). B41: ALQR2 (academy of a pool). */
const CODE_STARTS = ['alqr1', 'alqr2'];

/**
 * True when `text` (2+ characters) is the start of an academy code, with Caps Lock or not:
 * `AL`, `ALQR1.Ab…`, `alqr1.aB…`. Only those may span a pause (a person never types like that).
 */
export function looksLikeCodeStart(text: string): boolean {
  const start = text.slice(0, 5).toLowerCase();
  return text.length >= 2 && CODE_STARTS.some((code) => code.startsWith(start));
}

export interface Wedge {
  /**
   * Feeds one `KeyboardEvent.key`. Returns the text read when `key` ends a fast burst (Enter or
   * Tab), otherwise null. Other named keys (Shift, Alt…) are skipped without breaking the burst.
   */
  push(key: string, at: number): string | null;
  /** True while a fast burst is being typed (its Enter must not reach the page). */
  readonly reading: boolean;
  reset(): void;
}

export function createWedge(options: WedgeOptions = {}): Wedge {
  const maxGap = options.maxGapMs ?? WEDGE_MAX_GAP_MS;
  const minLength = options.minLength ?? WEDGE_MIN_LENGTH;
  const maxLength = options.maxLength ?? WEDGE_MAX_LENGTH;
  const stallMs = options.stallMs ?? WEDGE_STALL_MS;
  const maxStalls = options.maxStalls ?? WEDGE_MAX_STALLS;
  /** Fast characters since the last pause. */
  let buffer = '';
  /** Start of an academy code typed before one or more pauses (F24). */
  let held = '';
  let stalls = 0;
  let lastAt = 0;
  /** A burst longer than `maxLength`: nothing of it is read (not even its tail). */
  let overflow = false;

  const reset = () => {
    buffer = '';
    held = '';
    stalls = 0;
    lastAt = 0;
    overflow = false;
  };
  /** A pause after `gap` ms that does not end the code being read. */
  const isStall = (gap: number) =>
    !overflow && gap <= stallMs && stalls < maxStalls && looksLikeCodeStart(held + buffer);

  return {
    get reading() {
      return overflow || buffer.length >= 2 || held.length > 0;
    },
    reset,
    push(key, at) {
      if (key === 'Enter' || key === 'Tab') {
        const gap = at - lastAt;
        // A new code typed after a cut one is read alone (its start is never glued to junk).
        const text = overflow ? '' : held && !looksLikeCodeStart(buffer) ? held + buffer : buffer;
        const fast = buffer.length > 0 && (gap <= maxGap * 2 || isStall(gap));
        reset();
        return fast && text.length >= minLength ? text : null;
      }
      if (key.length !== 1) return null;
      const started = buffer.length > 0 || held.length > 0 || overflow;
      if (started && at - lastAt > maxGap) {
        if (isStall(at - lastAt)) {
          held += buffer;
          stalls += 1;
        } else {
          held = '';
          stalls = 0;
          overflow = false;
        }
        buffer = '';
      }
      lastAt = at;
      if (overflow) return null;
      buffer += key;
      if (held.length + buffer.length > maxLength) {
        buffer = '';
        held = '';
        overflow = true;
      }
      return null;
    },
  };
}

/**
 * True when a reader typed an academy code with another keyboard language: the prefix survives
 * (letters and "1" are in the same place) but `-`, `_` or `.` came out as `'`, `?`, `/`, `ñ`…
 */
export function looksLikeWrongLayout(text: string): boolean {
  return /^ALQR[12]/.test(text) && /[^A-Za-z0-9._-]/.test(text);
}

/** Caps Lock on the computer swaps the case of every letter the reader types. */
export function looksLikeCapsLock(text: string): boolean {
  return /^alqr[12]/.test(text);
}

/** The local refusal of a code typed by a reader: Caps Lock and keyboard language get their own. */
export function readerProblem(
  reason: LocalRefusal,
  text: string,
): LocalRefusal | 'layout' | 'caps-lock' {
  if (reason !== 'format') return reason;
  if (looksLikeCapsLock(text)) return 'caps-lock';
  return looksLikeWrongLayout(text) ? 'layout' : 'format';
}
