'use client';

import { useCallback, useRef, useState } from 'react';
import { createRepeatGuard, type RepeatDecision } from '@/lib/attendance/repeat-guard';
import { type Flash, flashOf, isDone, isNewRecord, repeatFlash } from '@/lib/attendance/scan-flash';
import type { ScanOutcome } from '@/lib/attendance/scan-outcome';
import { useScanFeedback } from './use-scan-feedback';

/**
 * F21 · what the scanner shows after a reading: the result card (`outcome`), the flash over the
 * camera (or the red alarm), sound + vibration, the session counter and the repeat guard.
 */
export function useScanAnswers() {
  const feedback = useScanFeedback();
  const { signal } = feedback;
  const [outcome, setOutcome] = useState<ScanOutcome | null>(null);
  const [flash, setFlash] = useState<(Flash & { id: number }) | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [count, setCount] = useState(0);
  const guard = useRef(createRepeatGuard());
  const seq = useRef(0);

  const showFlash = useCallback(
    (next: Flash) => {
      seq.current += 1;
      setFlash({ ...next, id: seq.current });
      setWaiting(false);
      signal(next.cue);
    },
    [signal],
  );

  const closeFlash = useCallback(() => {
    setFlash(null);
    setWaiting(false);
  }, []);

  /** `text` = the code read, `at` = reading time, `name` = student (for "Ya leído"). */
  const answer = useCallback(
    (next: ScanOutcome, text: string, at: number, name: string | null = null) => {
      setOutcome(next);
      guard.current.answered(text, at, isDone(next), name);
      if (isNewRecord(next)) setCount((n) => n + 1);
      const shown = flashOf(next);
      if (shown) showFlash(shown);
      else {
        setFlash(null);
        signal('alarm');
      }
    },
    [showFlash, signal],
  );

  /** Repeats of the last code: ignored, or one local "Ya leído hace N s" (no request). */
  const checkRepeat = useCallback(
    (text: string, now: number): RepeatDecision['action'] => {
      const decision = guard.current.check(text, now);
      if (decision.action === 'notice') showFlash(repeatFlash(decision.seconds, decision.name));
      return decision.action;
    },
    [showFlash],
  );

  /** A reader read while a flash waits for "Entendido": error tone + hint, nothing is sent. */
  const blockedRead = useCallback(() => {
    setWaiting(true);
    signal('error');
  }, [signal]);

  /** "Siguiente alumno" of the red alarm. */
  const clearOutcome = useCallback(() => {
    setOutcome(null);
    guard.current.clear();
  }, []);

  return {
    outcome,
    setOutcome,
    flash,
    waiting,
    count,
    answer,
    checkRepeat,
    closeFlash,
    blockedRead,
    clearOutcome,
    soundOn: feedback.soundOn,
    toggleSound: feedback.toggleSound,
  };
}
