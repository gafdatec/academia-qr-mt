// @vitest-environment happy-dom
import { BRAND } from '@alq/shared';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type BeforeInstallPromptEvent,
  INSTALL_DISMISS_KEY,
  resetInstallCapture,
  startInstallCapture,
} from '@/lib/pwa/install';
import { InstallAppCard, installTitle } from './install-app-card';

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const IPHONE_CHROME = IPHONE_SAFARI.replace('Version/18.5', 'CriOS/138.0');

function useAgent(userAgent: string) {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
}

function firePrompt() {
  const event = new Event('beforeinstallprompt', { cancelable: true }) as BeforeInstallPromptEvent;
  const prompt = vi.fn(async () => undefined);
  Object.assign(event, { prompt, userChoice: Promise.resolve({ outcome: 'accepted' }) });
  act(() => {
    window.dispatchEvent(event);
  });
  return prompt;
}

let stop: () => void = () => undefined;
beforeEach(() => {
  stop = startInstallCapture(window);
});
afterEach(() => {
  cleanup();
  stop();
  resetInstallCapture();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('InstallAppCard (F38, M3)', () => {
  it('says what it is for with the academy name', () => {
    expect(installTitle(BRAND.shortName)).toBe(
      `Instala ${BRAND.shortName}: funciona incluso sin internet`,
    );
  });

  it('shows nothing where the browser cannot install', () => {
    render(<InstallAppCard />);
    expect(screen.queryByTestId('install-app')).toBeNull();
  });

  it('Chrome/Android: appears with the browser event and opens its install dialog', async () => {
    render(<InstallAppCard />);
    const prompt = firePrompt();
    const region = screen.getByRole('region', { name: installTitle(BRAND.shortName) });
    expect(region).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Instalar app' }));
    });
    expect(prompt).toHaveBeenCalledTimes(1);
    // The event is used up: the card leaves until the browser offers it again.
    expect(screen.queryByTestId('install-app')).toBeNull();
  });

  it('disappears once the app is installed', () => {
    render(<InstallAppCard />);
    firePrompt();
    act(() => {
      window.dispatchEvent(new Event('appinstalled'));
    });
    expect(screen.queryByTestId('install-app')).toBeNull();
  });

  it('iPhone Safari: explains Compartir → Agregar a inicio', () => {
    useAgent(IPHONE_SAFARI);
    render(<InstallAppCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Instalar app' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Compartir');
    expect(dialog.textContent).toContain('Agregar a inicio');
  });

  it('iPhone with another browser: asks to open Safari', () => {
    useAgent(IPHONE_CHROME);
    render(<InstallAppCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Instalar app' }));
    expect(screen.getByRole('dialog').textContent).toContain('solo Safari');
  });

  it('dismissible: "Ahora no" hides it and remembers it on this browser', () => {
    useAgent(IPHONE_SAFARI);
    render(<InstallAppCard dismissible />);
    fireEvent.click(screen.getByRole('button', { name: /Ahora no/ }));
    expect(screen.queryByTestId('install-app')).toBeNull();
    expect(localStorage.getItem(INSTALL_DISMISS_KEY)).not.toBeNull();
    cleanup();
    render(<InstallAppCard dismissible />);
    expect(screen.queryByTestId('install-app')).toBeNull();
  });

  it('not dismissible on the login page (no "Ahora no")', () => {
    useAgent(IPHONE_SAFARI);
    render(<InstallAppCard />);
    expect(screen.queryByRole('button', { name: /Ahora no/ })).toBeNull();
  });
});
