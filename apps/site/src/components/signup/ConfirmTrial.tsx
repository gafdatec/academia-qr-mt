'use client';

import { TRIAL_DAYS, TRIAL_TOKEN_RE } from '@alq/shared';
import { useEffect, useState } from 'react';
import { REGISTER_PATH, waLink } from '@/content/site';

type State =
  | { kind: 'loading' | 'ready' | 'working' | 'invalid' }
  | { kind: 'error'; message: string }
  | { kind: 'exists'; url: string };

/**
 * F41 · "Crear mi academia". It takes a click on purpose: mail scanners open the links of an
 * email, and that alone must not use the token.
 */
export function ConfirmTrial() {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [token, setToken] = useState('');

  useEffect(() => {
    const value = window.location.hash.slice(1);
    const ok = TRIAL_TOKEN_RE.test(value);
    setToken(ok ? value : '');
    setState({ kind: ok ? 'ready' : 'invalid' });
  }, []);

  async function create() {
    setState({ kind: 'working' });
    try {
      const res = await fetch('/api/registro/confirmar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        code?: string;
        message?: string;
        url?: string;
        passwordUrl?: string | null;
      };
      if (res.ok && body.url) {
        // Used: out of the address bar and of the history.
        window.history.replaceState(null, '', window.location.pathname);
        if (body.passwordUrl) window.location.assign(body.passwordUrl);
        else setState({ kind: 'exists', url: body.url });
        return;
      }
      if (body.code === 'INVALID') setState({ kind: 'invalid' });
      else setState({ kind: 'error', message: body.message ?? 'No pudimos crear tu academia.' });
    } catch {
      setState({
        kind: 'error',
        message: 'Sin conexión: revisa tu Internet e inténtalo otra vez.',
      });
    }
  }

  if (state.kind === 'invalid') {
    return (
      <div className="signup-done" role="status">
        <h1>Este enlace no sirve.</h1>
        <p>
          Puede estar incompleto o haber vencido (dura 24 horas). Abre el último correo que te
          enviamos o registra tu academia otra vez.
        </p>
        <div className="s-actions">
          <a className="btn btn-brand" href={REGISTER_PATH}>
            Registrar mi academia
          </a>
          <a
            className="btn btn-ghost-ink"
            href={waLink('Hola, el enlace para crear mi academia no funciona.')}
            target="_blank"
            rel="noopener"
          >
            Pedir ayuda por WhatsApp
          </a>
        </div>
      </div>
    );
  }
  if (state.kind === 'exists') {
    return (
      <div className="signup-done" role="status">
        <h1>Tu academia ya está creada.</h1>
        <p>
          Ingresa con tu correo. Si todavía no elegiste tu contraseña, usa «¿Olvidaste tu
          contraseña?».
        </p>
        <a className="btn btn-brand" href={`${state.url}/ingresar`}>
          Ir a mi academia
        </a>
      </div>
    );
  }
  const working = state.kind === 'working';
  return (
    <div className="signup-done">
      <h1>Tu correo está confirmado.</h1>
      <p>Crea tu academia y elige tu contraseña. Tus {TRIAL_DAYS} días de prueba empiezan ahora.</p>
      <div className="s-actions">
        <button
          className="btn btn-brand"
          type="button"
          onClick={create}
          disabled={state.kind === 'loading' || working}
        >
          {working ? 'Creando tu academia…' : 'Crear mi academia'}
        </button>
      </div>
      <p className="s-msg" role="alert">
        {state.kind === 'error' ? state.message : ''}
      </p>
    </div>
  );
}
