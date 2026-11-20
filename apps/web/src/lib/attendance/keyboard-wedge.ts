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
}

export const WEDGE_MAX_GAP_MS = 50;
export const WEDGE_MIN_LENGTH = 20;
export const WEDGE_MAX_LENGTH = 512;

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
  let buffer = '';
  let lastAt = 0;
  /** A burst longer than `maxLength`: nothing of it is read (not even its tail). */
  let overflow = false;

  const reset = () => {
    buffer = '';
    lastAt = 0;
    overflow = false;
  };

  return {
    get reading() {
      return overflow || buffer.length >= 2;
    },
    reset,
    push(key, at) {
      if (key === 'Enter' || key === 'Tab') {
        const text = overflow ? '' : buffer;
        const fast = text.length > 0 && at - lastAt <= maxGap * 2;
        reset();
        return fast && text.length >= minLength ? text : null;
      }
      if (key.length !== 1) return null;
      if ((buffer.length > 0 || overflow) && at - lastAt > maxGap) {
        buffer = '';
        overflow = false;
      }
      lastAt = at;
      if (overflow) return null;
      buffer += key;
      if (buffer.length > maxLength) {
        buffer = '';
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
  return /^ALQR1/.test(text) && /[^A-Za-z0-9._-]/.test(text);
}

/** Caps Lock on the computer swaps the case of every letter the reader types. */
export function looksLikeCapsLock(text: string): boolean {
  return /^alqr1/.test(text);
}

/** The local refusal of a code typed by a reader: Caps Lock and keyboard language get their own. */
export function readerProblem(
  reason: 'format' | 'signature',
  text: string,
): 'format' | 'signature' | 'layout' | 'caps-lock' {
  if (reason !== 'format') return reason;
  if (looksLikeCapsLock(text)) return 'caps-lock';
  return looksLikeWrongLayout(text) ? 'layout' : 'format';
}
