// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type BeforeInstallPromptEvent,
  canOfferInstall,
  dismissInstallCard,
  INSTALL_DISMISS_DAYS,
  INSTALL_DISMISS_KEY,
  type InstallEnv,
  installCardDismissed,
  installMode,
  isIos,
  isIosSafari,
  promptInstall,
  resetInstallCapture,
  startInstallCapture,
} from './install';

const UA = {
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  iphoneChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0 Mobile/15E148 Safari/604.1',
  iphoneInstagram:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 390.0',
  ipadAsMac:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
  android:
    'Mozilla/5.0 (Linux; Android 15; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0 Mobile Safari/537.36',
};

const env = (userAgent: string, extra: Partial<InstallEnv> = {}): InstallEnv => ({
  userAgent,
  maxTouchPoints: 0,
  standalone: false,
  ...extra,
});

function fakePromptEvent(outcome: 'accepted' | 'dismissed') {
  const event = new Event('beforeinstallprompt', { cancelable: true }) as BeforeInstallPromptEvent;
  const prompt = vi.fn(async () => undefined);
  Object.assign(event, { prompt, userChoice: Promise.resolve({ outcome }) });
  return { event, prompt };
}

let stop: (() => void) | null = null;
afterEach(() => {
  stop?.();
  stop = null;
  resetInstallCapture();
  localStorage.clear();
});

describe('platform detection', () => {
  it('iPhone and iPadOS (Mac with touch) are iOS; a Mac without touch and Android are not', () => {
    expect(isIos(env(UA.iphoneSafari))).toBe(true);
    expect(isIos(env(UA.ipadAsMac, { maxTouchPoints: 5 }))).toBe(true);
    expect(isIos(env(UA.ipadAsMac))).toBe(false);
    expect(isIos(env(UA.android))).toBe(false);
  });

  it('only Safari can install on iOS (not Chrome or in-app browsers)', () => {
    expect(isIosSafari(UA.iphoneSafari)).toBe(true);
    expect(isIosSafari(UA.iphoneChrome)).toBe(false);
    expect(isIosSafari(UA.iphoneInstagram)).toBe(false);
  });
});

describe('installMode', () => {
  const none = { prompt: false, installed: false };
  it.each([
    [
      'installed app (standalone)',
      env(UA.android, { standalone: true }),
      { prompt: true, installed: false },
      'installed',
    ],
    ['appinstalled fired', env(UA.android), { prompt: false, installed: true }, 'installed'],
    ['Chromium with the event kept', env(UA.android), { prompt: true, installed: false }, 'prompt'],
    ['Chromium without the event', env(UA.android), none, 'unavailable'],
    ['iPhone Safari', env(UA.iphoneSafari), none, 'ios-safari'],
    ['iPhone Chrome', env(UA.iphoneChrome), none, 'ios-other'],
  ] as const)('%s → %s', (_name, e, state, mode) => {
    expect(installMode(e, state)).toBe(mode);
  });

  it('a button is offered only where installing is possible', () => {
    expect(canOfferInstall('prompt')).toBe(true);
    expect(canOfferInstall('ios-safari')).toBe(true);
    expect(canOfferInstall('ios-other')).toBe(true);
    expect(canOfferInstall('installed')).toBe(false);
    expect(canOfferInstall('unavailable')).toBe(false);
  });
});

describe('install event capture', () => {
  it('keeps the event (no browser mini-infobar) and replays it once', async () => {
    stop = startInstallCapture(window);
    const { event, prompt } = fakePromptEvent('accepted');
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);

    await expect(promptInstall()).resolves.toBe('accepted');
    expect(prompt).toHaveBeenCalledTimes(1);
    // The browser allows each event only once.
    await expect(promptInstall()).resolves.toBe('unavailable');
  });

  it('reports a dismissed dialog', async () => {
    stop = startInstallCapture(window);
    window.dispatchEvent(fakePromptEvent('dismissed').event);
    await expect(promptInstall()).resolves.toBe('dismissed');
  });

  it('without an event there is nothing to prompt', async () => {
    await expect(promptInstall()).resolves.toBe('unavailable');
  });

  it('starting twice registers the listeners once', () => {
    const add = vi.spyOn(window, 'addEventListener');
    stop = startInstallCapture(window);
    startInstallCapture(window);
    expect(add.mock.calls.filter(([type]) => String(type) === 'beforeinstallprompt')).toHaveLength(
      1,
    );
  });
});

describe('"Ahora no" of the portal card', () => {
  const now = Date.UTC(2026, 11, 14);
  const day = 24 * 60 * 60 * 1000;

  it(`hides the card for ${INSTALL_DISMISS_DAYS} days on this browser`, () => {
    expect(installCardDismissed(localStorage, now)).toBe(false);
    dismissInstallCard(localStorage, now);
    expect(localStorage.getItem(INSTALL_DISMISS_KEY)).toBe(String(now));
    expect(installCardDismissed(localStorage, now + 29 * day)).toBe(true);
    expect(installCardDismissed(localStorage, now + 30 * day)).toBe(false);
  });

  it('a broken or missing storage never breaks the screen (the card just shows)', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    } as unknown as Storage;
    expect(() => dismissInstallCard(broken, now)).not.toThrow();
    expect(installCardDismissed(broken, now)).toBe(false);
    expect(installCardDismissed(undefined, now)).toBe(false);
    localStorage.setItem(INSTALL_DISMISS_KEY, 'basura');
    expect(installCardDismissed(localStorage, now)).toBe(false);
  });
});
