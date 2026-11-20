'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { createWedge } from '@/lib/attendance/keyboard-wedge';

/** Typing in a field (a dialog of the scanner) is never a reading. */
function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

/**
 * F21 · USB / Bluetooth QR readers (keyboard mode) on the scanner screen. A fast burst ending in
 * Enter is a reading: it goes to `onCode` (same checks as the camera), or to `onBlocked` while
 * something waits for the operator (its Enter never presses the focused button).
 */
export function useKeyboardScanner({
  onCode,
  blocked,
  onBlocked,
}: {
  onCode: (text: string) => void;
  blocked: () => boolean;
  onBlocked: () => void;
}): void {
  const latest = useRef({ onCode, blocked, onBlocked });
  latest.current = { onCode, blocked, onBlocked };

  useEffect(() => {
    const wedge = createWedge();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || isEditable(event.target)) {
        wedge.reset();
        return;
      }
      const ending = event.key === 'Enter' || event.key === 'Tab';
      const wasReading = wedge.reading;
      const text = wedge.push(event.key, event.timeStamp || performance.now());
      if (ending && (text || wasReading)) event.preventDefault();
      if (!text) return;
      if (latest.current.blocked()) latest.current.onBlocked();
      else latest.current.onCode(text);
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, []);
}

function subscribeFocus(listener: () => void): () => void {
  window.addEventListener('focus', listener);
  window.addEventListener('blur', listener);
  return () => {
    window.removeEventListener('focus', listener);
    window.removeEventListener('blur', listener);
  };
}

/** The reader types into the active window: false when another window has the focus. */
export function useWindowFocused(): boolean {
  return useSyncExternalStore(
    subscribeFocus,
    () => document.hasFocus(),
    () => true,
  );
}
