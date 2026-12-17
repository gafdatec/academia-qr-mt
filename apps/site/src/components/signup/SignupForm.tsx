'use client';

import { type SignupInput, signupSummary } from '@alq/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SITE, waLink } from '@/content/site';
import { gsap, MOTION_OK, useGSAP } from '@/lib/gsap';
import {
  DRAFT_KEY,
  EMPTY_FORM,
  errorsFromPaths,
  type FieldErrors,
  type FieldKey,
  planFromQuery,
  progress,
  readDraft,
  type SignupFormState,
  toPayload,
  validate,
  writeDraft,
} from '@/lib/signup-form';
import { fieldId } from './fields';
import { type OpenedTrial, SignupDone } from './SignupDone';
import { SignupSections } from './SignupSections';
import { Turnstile } from './Turnstile';

/**
 * F32 · signup form of the site. Validates with the B28 schema, sends to `/api/registro` with a
 * Turnstile token and keeps a draft in this browser until it is sent. If the online send is not
 * possible, the same summary goes by WhatsApp or can be copied.
 */
type Status =
  | { kind: 'idle' | 'sending' }
  | { kind: 'error'; message: string; data: SignupInput | null }
  | { kind: 'sent'; data: SignupInput; submissionId: string; trial: OpenedTrial | null };

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '';

function save(state: SignupFormState) {
  try {
    localStorage.setItem(DRAFT_KEY, writeDraft(state));
  } catch {
    // private mode or full storage: the form still works without a draft
  }
}

export function SignupForm() {
  const root = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<SignupFormState>(EMPTY_FORM);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [token, setToken] = useState('');
  const [captchaDown, setCaptchaDown] = useState(!SITE_KEY);
  const [resetKey, setResetKey] = useState(0);
  const [armed, setArmed] = useState(false);
  const [website, setWebsite] = useState('');
  const last = useRef<{ body: string; id: string } | null>(null);

  useEffect(() => {
    let draft = EMPTY_FORM;
    try {
      draft = readDraft(localStorage.getItem(DRAFT_KEY));
    } catch {
      // no storage
    }
    const plan = planFromQuery(new URLSearchParams(window.location.search).get('plan'));
    setState(plan ? { ...draft, plan } : draft);
  }, []);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.set('[data-reveal]', { autoAlpha: 1 });
        gsap.from('.s-card, .signup-head > *', {
          y: 18,
          autoAlpha: 0,
          duration: 0.5,
          ease: 'power2.out',
          stagger: 0.06,
        });
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  const set = useCallback(<K extends FieldKey>(key: K, value: SignupFormState[K]) => {
    setState((prev) => {
      const next = { ...prev, [key]: value };
      save(next);
      return next;
    });
    setErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  }, []);

  const focusFirst = (errs: FieldErrors) => {
    const first = Object.keys(errs)[0] as FieldKey | undefined;
    if (!first) return;
    const el = document.getElementById(fieldId(first));
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    el?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    el?.focus({ preventScroll: true });
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    // Same data → same id (Resend idempotency); edited data → a new id.
    const draftBody = JSON.stringify(toPayload(state, ''));
    const id = last.current?.body === draftBody ? last.current.id : globalThis.crypto.randomUUID();
    last.current = { body: draftBody, id };
    const result = validate(state, id);
    setErrors(result.errors);
    if (!result.data) {
      setStatus({ kind: 'error', message: 'Revisa los datos marcados en rojo.', data: null });
      focusFirst(result.errors);
      return;
    }
    if (captchaDown) {
      setStatus({
        kind: 'error',
        message: 'El envío en línea no está disponible.',
        data: result.data,
      });
      return;
    }
    if (!token) {
      setStatus({
        kind: 'error',
        message: 'Completa la verificación antes de enviar.',
        data: null,
      });
      return;
    }
    setStatus({ kind: 'sending' });
    try {
      const res = await fetch('/api/registro', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...toPayload(state, id), turnstileToken: token, website }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        message?: string;
        code?: string;
        fields?: string[];
        trial?: OpenedTrial;
      };
      if (res.ok) {
        try {
          localStorage.removeItem(DRAFT_KEY);
        } catch {
          // nothing to clear
        }
        setStatus({
          kind: 'sent',
          data: result.data,
          submissionId: id,
          trial: body.trial ?? null,
        });
        window.scrollTo({ top: 0 });
        return;
      }
      if (body.fields?.length) {
        const errs = errorsFromPaths(body.fields, state);
        if (body.code === 'SUBDOMAIN_TAKEN') errs.preferredSubdomain = body.message;
        setErrors(errs);
        focusFirst(errs);
      }
      setStatus({
        kind: 'error',
        message: body.message ?? 'No pudimos enviar tus datos.',
        data: body.fields?.length ? null : result.data,
      });
    } catch {
      setStatus({
        kind: 'error',
        message: 'Sin conexión: no se enviaron tus datos.',
        data: result.data,
      });
    }
    setResetKey((k) => k + 1);
  }

  function clear() {
    if (!armed) {
      setArmed(true);
      setTimeout(() => setArmed(false), 4000);
      return;
    }
    setArmed(false);
    setState(EMPTY_FORM);
    setErrors({});
    setStatus({ kind: 'idle' });
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      // nothing to clear
    }
  }

  if (status.kind === 'sent')
    return (
      <SignupDone data={status.data} submissionId={status.submissionId} trial={status.trial} />
    );

  const { done, total } = progress(state);
  const fallback = status.kind === 'error' ? status.data : null;
  return (
    <div ref={root}>
      <header className="signup-head">
        <h1 data-reveal>Empieza con Acadexy</h1>
        <p data-reveal>
          Unos 5 minutos. Solo pedimos lo necesario para crear tu cuenta. Lo que escribas (salvo los
          números de documento) se guarda solo en este navegador hasta 7 días o hasta que lo envíes.
        </p>
      </header>
      <form className="signup" noValidate onSubmit={submit}>
        <SignupSections bind={{ state, errors, set }} />

        <section className="s-card" aria-labelledby="s-6">
          <h2 id="s-6">
            <span className="s-num">6</span>Enviar
          </h2>
          <div className="hp" aria-hidden="true">
            <label htmlFor="f-website">No llenar</label>
            <input
              id="f-website"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
            />
          </div>
          {captchaDown ? null : (
            <Turnstile
              siteKey={SITE_KEY}
              resetKey={resetKey}
              onToken={setToken}
              onUnavailable={() => setCaptchaDown(true)}
            />
          )}
          <div className="s-actions">
            <button className="btn btn-brand" type="submit" disabled={status.kind === 'sending'}>
              {status.kind === 'sending' ? 'Enviando…' : 'Enviar mis datos'}
            </button>
            <button className="btn btn-ghost-ink" type="button" onClick={clear}>
              {armed ? 'Toca otra vez para borrar todo' : 'Borrar formulario'}
            </button>
          </div>
          <p className="s-msg" role="alert">
            {status.kind === 'error' ? status.message : ''}
          </p>
          {fallback ? (
            <div className="s-fallback">
              <p>Puedes enviarnos los mismos datos por WhatsApp o copiarlos:</p>
              <a
                className="btn btn-brand"
                href={waLink(signupSummary(fallback))}
                target="_blank"
                rel="noopener"
              >
                Enviar por WhatsApp
              </a>
              <button
                className="btn btn-ghost-ink"
                type="button"
                onClick={() => navigator.clipboard?.writeText(signupSummary(fallback))}
              >
                Copiar resumen
              </button>
            </div>
          ) : null}
          <p className="s-contact">
            WhatsApp {SITE.whatsappDisplay} · {SITE.email} · {SITE.supportHours}
          </p>
        </section>
      </form>
      <div className="s-bar" aria-hidden="true">
        <div className="wrap s-bar-in">
          <span>
            {done} de {total} datos obligatorios
          </span>
          <span className="s-track">
            <i style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
          </span>
        </div>
      </div>
    </div>
  );
}
