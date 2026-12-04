'use client';

import { useState } from 'react';
import { WA_DEMO } from '@/content/site';
import {
  EMPTY_RECEIPT_FORM,
  type ReceiptForm,
  type ReceiptFormErrors,
  type ReceiptFormField,
  type ReceiptView,
  readReceiptForm,
} from '@/lib/receipt-lookup';
import { ReceiptResult } from './ReceiptResult';

const FIELDS: {
  k: ReceiptFormField;
  label: string;
  hint: string;
  input: React.InputHTMLAttributes<HTMLInputElement>;
}[] = [
  {
    k: 'fullNumber',
    label: 'Serie y número',
    hint: 'Como figura en el comprobante, por ejemplo B001-12 o F001-00000012.',
    input: { autoComplete: 'off', autoCapitalize: 'characters', spellCheck: false, maxLength: 20 },
  },
  { k: 'issueDate', label: 'Fecha de emisión', hint: '', input: { type: 'date' } },
  {
    k: 'total',
    label: 'Importe total (S/)',
    hint: 'Con IGV, por ejemplo 110.00.',
    input: { inputMode: 'decimal', autoComplete: 'off', maxLength: 20 },
  },
  {
    k: 'document',
    label: 'Tu DNI o RUC',
    hint: 'El documento con el que se emitió el comprobante.',
    input: { inputMode: 'text', autoComplete: 'off', maxLength: 20 },
  },
];

type Phase =
  | { kind: 'form'; message: string }
  | { kind: 'busy' }
  | { kind: 'found'; receipt: ReceiptView };

/**
 * B33 · consulta del comprador: the four fields go to POST /api/comprobantes (same origin) and the
 * document comes back with its files. Nothing is stored in the browser; every value is React text.
 */
export function ReceiptLookup() {
  const [form, setForm] = useState<ReceiptForm>(EMPTY_RECEIPT_FORM);
  const [errors, setErrors] = useState<ReceiptFormErrors>({});
  const [phase, setPhase] = useState<Phase>({ kind: 'form', message: '' });

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const read = readReceiptForm(form);
    if (!read.ok) {
      setErrors(read.errors);
      setPhase({ kind: 'form', message: 'Revisa los datos marcados.' });
      return;
    }
    setErrors({});
    setPhase({ kind: 'busy' });
    try {
      const res = await fetch('/api/comprobantes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(read.lookup),
        cache: 'no-store',
        credentials: 'omit',
      });
      const body = (await res.json().catch(() => null)) as
        | { ok: true; receipt: ReceiptView }
        | { ok: false; message?: string }
        | null;
      if (res.ok && body?.ok) return setPhase({ kind: 'found', receipt: body.receipt });
      const message =
        res.status === 429
          ? 'Hiciste muchas consultas seguidas. Espera un minuto y vuelve a intentarlo.'
          : body && !body.ok && body.message
            ? body.message
            : 'No pudimos hacer la consulta. Vuelve a intentarlo.';
      setPhase({ kind: 'form', message });
    } catch {
      setPhase({ kind: 'form', message: 'No pudimos hacer la consulta. Revisa tu conexión.' });
    }
  }

  if (phase.kind === 'found') {
    return (
      <ReceiptResult
        receipt={phase.receipt}
        onBack={() => {
          setForm(EMPTY_RECEIPT_FORM);
          setPhase({ kind: 'form', message: '' });
        }}
      />
    );
  }
  return (
    <form className="s-card" onSubmit={submit} noValidate aria-labelledby="receipt-form-title">
      <h2 id="receipt-form-title">Datos del comprobante</h2>
      <p className="s-lead">
        Los cuatro datos están impresos en tu factura, boleta o nota de crédito.
      </p>
      <div className="s-grid">
        {FIELDS.map(({ k, label, hint, input }) => (
          <div className="f" key={k}>
            <label htmlFor={`r-${k}`}>{label}</label>
            <input
              id={`r-${k}`}
              name={k}
              value={form[k]}
              onChange={(e) => setForm({ ...form, [k]: e.target.value })}
              aria-invalid={errors[k] ? true : undefined}
              aria-describedby={
                [hint ? `r-${k}-hint` : '', errors[k] ? `r-${k}-error` : '']
                  .filter(Boolean)
                  .join(' ') || undefined
              }
              required
              {...input}
            />
            {hint ? (
              <span className="f-hint" id={`r-${k}-hint`}>
                {hint}
              </span>
            ) : null}
            {errors[k] ? (
              <span className="f-error" id={`r-${k}-error`}>
                {errors[k]}
              </span>
            ) : null}
          </div>
        ))}
      </div>
      <div className="s-actions">
        <button type="submit" className="btn btn-brand" disabled={phase.kind === 'busy'}>
          {phase.kind === 'busy' ? 'Buscando…' : 'Consultar'}
        </button>
      </div>
      <p className="s-msg" role="status" aria-live="polite">
        {phase.kind === 'form' ? phase.message : ''}
      </p>
      <p className="s-contact">
        ¿No lo encuentras? Escríbenos por{' '}
        <a href={WA_DEMO} target="_blank" rel="noopener">
          WhatsApp
        </a>
        .
      </p>
    </form>
  );
}
