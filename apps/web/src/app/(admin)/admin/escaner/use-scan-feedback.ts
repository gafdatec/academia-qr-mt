'use client';

import { useCallback } from 'react';
import { ALARM_VIBRATION } from '@/lib/attendance/scan-alarm';
import type { ScanCue } from '@/lib/attendance/scan-flash';
import { playCue, useScannerSound } from '@/lib/attendance/scanner-sound';

const buzz = (pattern: number | number[]) => navigator.vibrate?.(pattern);

/** Vibration of each answer (Android; iPhone browsers cannot vibrate: the sound and flash can). */
const VIBRATION: Record<ScanCue, number | number[]> = {
  success: 120,
  again: [60, 60, 60],
  debt: [120, 80, 120],
  error: [60, 60, 60, 60, 60],
  alarm: ALARM_VIBRATION,
};

/**
 * Sound + vibration after each reading (F16 → F21: every answer sounds, not only the red alarm).
 * The "Sonido" switch silences the tones; vibration always runs.
 */
export function useScanFeedback() {
  const sound = useScannerSound();
  const soundOn = sound.enabled;
  const signal = useCallback(
    (cue: ScanCue) => {
      buzz(VIBRATION[cue]);
      if (soundOn) playCue(cue);
    },
    [soundOn],
  );
  return { signal, soundOn, toggleSound: sound.toggle };
}
