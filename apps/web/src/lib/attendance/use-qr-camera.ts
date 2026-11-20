'use client';

import { type RefObject, useEffect, useRef, useState } from 'react';
import { createFrameDecoder } from './qr-decoder';

export type CameraState =
  | 'starting'
  | 'scanning'
  /** The page is not https (or localhost): browsers only give the camera to secure pages. */
  | 'insecure'
  | 'denied'
  | 'unavailable'
  | 'error';

/** Time between two analysed frames (≈ 4 per second: quick, light on the battery). */
export const SCAN_INTERVAL_MS = 250;

function cameraProblem(error: unknown): CameraState {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
  if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'NotReadableError') {
    return 'unavailable';
  }
  return 'error';
}

/**
 * Back camera → `<video>` → decoder loop. Calls `onCode` with every text read while `paused`
 * is false (the caller pauses while it talks to the API and drops repeats). The camera is
 * released when `active` turns false, when the tab is hidden and on unmount. `attempt` restarts
 * it (the "Reintentar" button after a denied permission).
 */
export function useQrCamera({
  video,
  active,
  paused,
  onCode,
  attempt = 0,
}: {
  video: RefObject<HTMLVideoElement | null>;
  active: boolean;
  paused: boolean;
  onCode: (text: string) => void;
  attempt?: number;
}): CameraState {
  const [state, setState] = useState<CameraState>('starting');
  const [visible, setVisible] = useState(true);
  // Latest values for the loop without restarting the camera.
  const latest = useRef({ paused, onCode });
  latest.current = { paused, onCode };

  useEffect(() => {
    const onVisibility = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    void attempt; // restart trigger
    if (!active || !visible) return;
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const start = async () => {
      if (!window.isSecureContext) return setState('insecure');
      if (!navigator.mediaDevices?.getUserMedia) return setState('unavailable');
      setState('starting');
      try {
        const opened = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
        });
        const element = video.current;
        if (stopped || !element) {
          // unmounted (or paused) while the permission prompt was open: release it at once
          for (const track of opened.getTracks()) track.stop();
          return;
        }
        stream = opened;
        element.srcObject = stream;
        element.muted = true;
        element.playsInline = true;
        await element.play();
        const decoder = await createFrameDecoder();
        if (stopped) return;
        setState('scanning');
        const tick = async () => {
          if (stopped) return;
          if (!latest.current.paused && element.readyState >= 2) {
            try {
              const text = await decoder.decode(element);
              if (text && !stopped && !latest.current.paused) latest.current.onCode(text);
            } catch {
              // a bad frame is skipped; the next one is read
            }
          }
          if (!stopped) timer = setTimeout(tick, SCAN_INTERVAL_MS);
        };
        void tick();
      } catch (error) {
        if (!stopped) setState(cameraProblem(error));
      }
    };
    void start();

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      for (const track of stream?.getTracks() ?? []) track.stop();
      if (video.current) video.current.srcObject = null;
    };
  }, [active, visible, attempt, video]);

  return state;
}
