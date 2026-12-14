'use client';

import { useCallback, useSyncExternalStore } from 'react';

/**
 * F38 (M3) · "Instalar app". Chrome, Edge and Android fire `beforeinstallprompt` once the app is
 * installable; we keep that event (it cannot be created again) and replay it from our own button.
 * iPhone and iPad never fire it: there the button explains "Compartir → Agregar a inicio" (only
 * Safari can install; other iOS browsers are told to open Safari). Nothing is shown when the app
 * already runs installed (standalone) or the browser cannot install it.
 */

/** Chromium's install event (not in the DOM typings). */
export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallMode = 'prompt' | 'ios-safari' | 'ios-other' | 'installed' | 'unavailable';
export type InstallResult = 'accepted' | 'dismissed' | 'unavailable';

export interface InstallEnv {
  userAgent: string;
  maxTouchPoints: number;
  standalone: boolean;
}

/** iPhone, iPod, or an iPad that reports itself as a Mac (iPadOS 13+, but with touch). */
export function isIos({
  userAgent,
  maxTouchPoints,
}: Pick<InstallEnv, 'userAgent' | 'maxTouchPoints'>) {
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

/** Safari itself (Chrome, Firefox, Edge, Opera and in-app browsers on iOS cannot install). */
export function isIosSafari(userAgent: string): boolean {
  return (
    /Safari\//.test(userAgent) &&
    !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|GSA\/|FBAN|FBAV|Instagram|Line\//.test(userAgent)
  );
}

export function installMode(
  env: InstallEnv,
  state: { prompt: boolean; installed: boolean },
): InstallMode {
  if (env.standalone || state.installed) return 'installed';
  if (state.prompt) return 'prompt';
  if (isIos(env)) return isIosSafari(env.userAgent) ? 'ios-safari' : 'ios-other';
  return 'unavailable';
}

/** True when the page runs as the installed app (Android/desktop display mode, iOS flag). */
export function runsStandalone(win: Window): boolean {
  const iosStandalone = (win.navigator as Navigator & { standalone?: boolean }).standalone === true;
  const media =
    typeof win.matchMedia === 'function' && win.matchMedia('(display-mode: standalone)').matches;
  return iosStandalone || media;
}

// ---------- one store per tab: the event may fire before any button is on screen ----------
let deferred: BeforeInstallPromptEvent | null = null;
let installed = false;
let started = false;
const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};

/** Called once by `Providers`; safe to call again (tests reset with `resetInstallCapture`). */
export function startInstallCapture(win: Window = window): () => void {
  if (started) return () => undefined;
  started = true;
  const onPrompt = (event: Event) => {
    // Keep Chrome's own mini-infobar away: the app shows its own button instead.
    event.preventDefault();
    deferred = event as BeforeInstallPromptEvent;
    notify();
  };
  const onInstalled = () => {
    installed = true;
    deferred = null;
    notify();
  };
  win.addEventListener('beforeinstallprompt', onPrompt);
  win.addEventListener('appinstalled', onInstalled);
  return () => {
    win.removeEventListener('beforeinstallprompt', onPrompt);
    win.removeEventListener('appinstalled', onInstalled);
    started = false;
  };
}

export function resetInstallCapture(): void {
  deferred = null;
  installed = false;
  notify();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function snapshot(): InstallMode {
  return installMode(
    {
      userAgent: navigator.userAgent,
      maxTouchPoints: navigator.maxTouchPoints ?? 0,
      standalone: runsStandalone(window),
    },
    { prompt: deferred !== null, installed },
  );
}

/** The server never knows: nothing is rendered there, so hydration always matches. */
const serverSnapshot = (): InstallMode => 'unavailable';

/** Shows the browser's install dialog (Chromium). The event can be used only once. */
export async function promptInstall(): Promise<InstallResult> {
  const event = deferred;
  if (!event) return 'unavailable';
  deferred = null;
  notify();
  try {
    await event.prompt();
    const { outcome } = await event.userChoice;
    return outcome;
  } catch {
    return 'unavailable';
  }
}

export function useInstallApp(): { mode: InstallMode; install: () => Promise<InstallResult> } {
  const mode = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const install = useCallback(() => promptInstall(), []);
  return { mode, install };
}

/** Modes where an install button makes sense. */
export function canOfferInstall(mode: InstallMode): boolean {
  return mode === 'prompt' || mode === 'ios-safari' || mode === 'ios-other';
}

// ---------- "Ahora no" on the portal card: hidden for 30 days on this browser ----------
export const INSTALL_DISMISS_KEY = 'alq.install-card.dismissed-at';
export const INSTALL_DISMISS_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Browser storage can be missing or throw (private mode, blocked): then the card just shows. */
export function installCardDismissed(storage: Storage | undefined, now: number): boolean {
  try {
    const at = Number(storage?.getItem(INSTALL_DISMISS_KEY));
    return Number.isFinite(at) && at > 0 && now - at < INSTALL_DISMISS_DAYS * DAY_MS;
  } catch {
    return false;
  }
}

export function dismissInstallCard(storage: Storage | undefined, now: number): void {
  try {
    storage?.setItem(INSTALL_DISMISS_KEY, String(now));
  } catch {
    // Nothing to keep: the card comes back on the next visit.
  }
}
