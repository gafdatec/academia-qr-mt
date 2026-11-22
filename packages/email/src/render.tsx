import { render } from '@react-email/render';
import type { ReactElement } from 'react';
import type { z } from 'zod';
import {
  AttendancePayloadSchema,
  ClassCancelledPayloadSchema,
  LegalAcceptancePayloadSchema,
  PasswordResetPayloadSchema,
  PaymentOverduePayloadSchema,
  PaymentReceiptPayloadSchema,
  RENDERABLE_TEMPLATES,
  type RenderableTemplate,
} from './payloads.js';
import { AttendanceEmail } from './templates/attendance.js';
import { ClassCancelledEmail } from './templates/class-cancelled.js';
import { LegalAcceptanceEmail } from './templates/legal-acceptance.js';
import { PasswordResetEmail } from './templates/password-reset.js';
import { PaymentOverdueEmail } from './templates/payment-overdue.js';
import { PaymentReceiptEmail } from './templates/payment-receipt.js';

export interface RenderOptions {
  /** Public web origin (APP_URL). Links in emails only point here. */
  appUrl: string;
}

export interface RenderedEmail {
  html: string;
  text: string;
}

/** The payload cannot be rendered (missing fields, foreign link...): retrying will not help. */
export class EmailPayloadError extends Error {
  constructor(
    readonly template: string,
    readonly fields: string[],
  ) {
    super(`Invalid payload for email template ${template}: ${fields.join(', ') || 'unknown'}`);
    this.name = 'EmailPayloadError';
  }
}

export function isRenderable(template: string): template is RenderableTemplate {
  return (RENDERABLE_TEMPLATES as readonly string[]).includes(template);
}

function parse<S extends z.ZodType>(template: string, schema: S, payload: unknown): z.output<S> {
  const result = schema.safeParse(payload);
  if (!result.success) {
    // Field paths only (never values: they are personal data).
    throw new EmailPayloadError(
      template,
      result.error.issues.map((i) => i.path.join('.') || '(root)'),
    );
  }
  return result.data;
}

function sameOrigin(url: string, appUrl: string): boolean {
  return URL.canParse(url) && new URL(url).origin === new URL(appUrl).origin;
}

function element(
  template: RenderableTemplate,
  payload: unknown,
  opts: RenderOptions,
): ReactElement {
  switch (template) {
    case 'ATTENDANCE_CONFIRMATION': {
      const p = parse(template, AttendancePayloadSchema, payload);
      return <AttendanceEmail p={p} portalUrl={new URL('/portal', opts.appUrl).toString()} />;
    }
    case 'PASSWORD_RESET': {
      const p = parse(template, PasswordResetPayloadSchema, payload);
      if (!sameOrigin(p.resetUrl, opts.appUrl)) throw new EmailPayloadError(template, ['resetUrl']);
      return <PasswordResetEmail p={p} />;
    }
    case 'PAYMENT_RECEIPT':
      return <PaymentReceiptEmail p={parse(template, PaymentReceiptPayloadSchema, payload)} />;
    case 'CLASS_CANCELLED':
      return <ClassCancelledEmail p={parse(template, ClassCancelledPayloadSchema, payload)} />;
    case 'PAYMENT_OVERDUE':
      return (
        <PaymentOverdueEmail
          p={parse(template, PaymentOverduePayloadSchema, payload)}
          portalUrl={new URL('/portal', opts.appUrl).toString()}
        />
      );
    case 'LEGAL_ACCEPTANCE': {
      const p = parse(template, LegalAcceptancePayloadSchema, payload);
      const bad = p.documents.findIndex((d) => !sameOrigin(d.url, opts.appUrl));
      if (bad >= 0) throw new EmailPayloadError(template, [`documents.${bad}.url`]);
      return <LegalAcceptanceEmail p={p} />;
    }
  }
}

/** Renders the HTML and plain-text versions of an outbox row. Throws EmailPayloadError. */
export async function renderEmail(
  template: string,
  payload: unknown,
  opts: RenderOptions,
): Promise<RenderedEmail> {
  if (!isRenderable(template)) throw new EmailPayloadError(template, ['template']);
  const el = element(template, payload, opts);
  const [html, text] = await Promise.all([render(el), render(el, { plainText: true })]);
  return { html, text };
}
