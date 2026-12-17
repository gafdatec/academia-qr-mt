import { describe, expect, it } from 'vitest';
import {
  createWedge,
  looksLikeCodeStart,
  WEDGE_MAX_GAP_MS,
  WEDGE_MAX_STALLS,
  WEDGE_STALL_MS,
} from './keyboard-wedge';

const CODE = 'ALQR1.AZ09-_azAZ09-_azAZ09.1.sig-_abcdefghijklmnop';

/**
 * Types `text` 4 ms per key with a pause of `pauses[i].ms` BEFORE the character at
 * `pauses[i].at`, then Enter (4 ms later, or `enterGap`). Returns what the wedge read.
 */
function typeWithPauses(
  text: string,
  pauses: { at: number; ms: number }[],
  enterGap = 4,
): { read: string | null; readingBeforeEnter: boolean } {
  const wedge = createWedge();
  let at = 1000;
  text.split('').forEach((key, i) => {
    const pause = pauses.find((p) => p.at === i);
    at += pause ? pause.ms : 4;
    wedge.push(key, at);
  });
  const readingBeforeEnter = wedge.reading;
  return { read: wedge.push('Enter', at + enterGap), readingBeforeEnter };
}

describe('F24 · a busy page does not cut a reader reading', () => {
  it('recognises the start of an academy code, with or without Caps Lock', () => {
    for (const text of ['AL', 'ALQ', 'ALQR1', 'ALQR1.abc', 'alqr1.ABC', 'Al', 'ALQR2.x', 'alqr2']) {
      expect(looksLikeCodeStart(text), text).toBe(true);
    }
    for (const text of ['A', 'garbage', 'ALQR3.x', 'XALQR1', '']) {
      expect(looksLikeCodeStart(text), text).toBe(false);
    }
  });

  it('a pause of the page inside the code keeps it whole (start, middle, before Enter)', () => {
    for (const at of [2, 5, 20, CODE.length - 1]) {
      expect(typeWithPauses(CODE, [{ at, ms: 300 }]).read, `pause before #${at}`).toBe(CODE);
    }
    expect(typeWithPauses(CODE, [{ at: 10, ms: WEDGE_STALL_MS }]).read).toBe(CODE);
    expect(typeWithPauses(CODE, [], 400).read).toBe(CODE);
  });

  it('accepts a few pauses, never one longer than the limit or too many', () => {
    const some = Array.from({ length: WEDGE_MAX_STALLS }, (_, i) => ({ at: 6 + i * 9, ms: 200 }));
    expect(typeWithPauses(CODE, some).read).toBe(CODE);
    const many = Array.from({ length: WEDGE_MAX_STALLS + 1 }, (_, i) => ({
      at: 6 + i * 9,
      ms: 200,
    }));
    expect(typeWithPauses(CODE, many).read).not.toBe(CODE);
    // A pause longer than the limit cuts it: only the tail is left (refused later as "format").
    expect(typeWithPauses(CODE, [{ at: 10, ms: WEDGE_STALL_MS + 1 }]).read).toBe(CODE.slice(10));
  });

  it('keeps Caps Lock codes whole too (the screen then explains the Caps Lock)', () => {
    const caps = 'alqr1.az09-_AZaz09-_AZaz09.1.SIG-_ABCDEFGHIJKLMNOP';
    expect(typeWithPauses(caps, [{ at: 8, ms: 250 }]).read).toBe(caps);
  });

  it('never glues junk or a cut code to a new reading', () => {
    // Fast junk that is not a code, a pause, then a code: only the code.
    expect(typeWithPauses(`zzzzzz${CODE}`, [{ at: 6, ms: 300 }]).read).toBe(CODE);
    // A cut start of a code, a pause, then a whole new code: the new one alone.
    // B41/F40: the longer code of a pool is read the same way
    const pool = `ALQR2.AZ09-_azAZ09-_azAZ09zz.${CODE.slice(6)}`;
    expect(typeWithPauses(pool, [{ at: 12, ms: 300 }]).read).toBe(pool);
    expect(typeWithPauses(`ALQR1.AZ${CODE}`, [{ at: 8, ms: 300 }]).read).toBe(CODE);
  });

  it('a person typing is still never a reading, even starting with "AL"', () => {
    // "AL" quick (two keys pressed together), then a person's pace: 180 ms per key.
    const text = 'ALQR1.AZ09-_azAZ09-_azAZ09.1.sig';
    const pauses = text
      .split('')
      .map((_, at) => ({ at, ms: 180 }))
      .filter((p) => p.at >= 2);
    const slow = typeWithPauses(text, pauses, 150);
    expect(slow.readingBeforeEnter).toBe(false);
    expect(slow.read).toBeNull();
  });

  it('reports a reading in progress across a pause (its Enter must not press a button)', () => {
    expect(typeWithPauses(CODE, [{ at: 12, ms: 300 }]).readingBeforeEnter).toBe(true);
    const wedge = createWedge();
    wedge.push('A', 0);
    wedge.push('L', WEDGE_MAX_GAP_MS - 1);
    wedge.push('Q', WEDGE_MAX_GAP_MS + 300);
    expect(wedge.reading).toBe(true);
  });
});
