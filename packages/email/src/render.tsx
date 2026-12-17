import { DEFAULT_ACADEMY_COLOR, LEGAL_PAGE_PATHS, PRODUCT } from '@alq/shared';
import { render } from '@react-email/render';
import type { ReactElement } from 'react';
import type { z } from 'zod';
import {
  AcademyNameContext,
  BRAND,
  BrandColorContext,
  headerColor,
  ReplyContext,
} from './layout.js';
import {
  AttendancePayloadSchema,
  ClassCancelledPayloadSchema,
  LegalAcceptancePayloadSchema,
  LegalPrivacyUpdatePayloadSchema,
  PasswordResetPayloadSchema,
  PaymentOverduePayloadSchema,
  PaymentReceiptPayloadSchema,
  RENDERABLE_TEMPLATES,
  type RenderableTemplate,
  RetentionNoticePayloadSchema,
} from './payloads.js';
import { AcademyAccessEmail, type AcademyAccessEmailProps } from './templates/academy-access.js';
import { AttendanceEmail } from './templates/attendance.js';
import { ClassCancelledEmail } from './templates/class-cancelled.js';
import { LegalAcceptanceEmail } from './templates/legal-acceptance.js';
import { LegalPrivacyUpdateEmail } from './templates/legal-privacy-update.js';
import { PasswordResetEmail } from './templates/password-reset.js';
import { PaymentOverdueEmail } from './templates/payment-overdue.js';
import { PaymentReceiptEmail } from './templates/payment-receipt.js';
import { RetentionNoticeEmail } from './templates/retention-notice.js';
import { TrialConfirmEmail, type TrialConfirmEmailProps } from './templates/trial-confirm.js';

export interface RenderOptions {
  /** Public web origin (APP_URL). Links in emails only point here. */
  appUrl: string;
  /**
   * B21: the API sends a Reply-To (`MAIL_REPLY_TO`). The footer then invites to reply instead of
   * saying "no respondas". Default false.
   */
  canReply?: boolean;
  /** B41: academy that sends the email (pool). Default: the brand of the installation. */
  academyName?: string;
  /** F40: color of that academy (hex). Default: the brand of the installation. */
  primaryColor?: string | null;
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
  // B18: every email to families links the privacy policy page (F23) on APP_URL.
  const privacyUrl = new URL(LEGAL_PAGE_PATHS.privacy, opts.appUrl).toString();
  switch (template) {
    case 'ATTENDANCE_CONFIRMATION': {
      const p = parse(template, AttendancePayloadSchema, payload);
      return (
        <AttendanceEmail
          p={p}
          portalUrl={new URL('/portal', opts.appUrl).toString()}
          privacyUrl={privacyUrl}
        />
      );
    }
    case 'PASSWORD_RESET': {
      const p = parse(template, PasswordResetPayloadSchema, payload);
      if (!sameOrigin(p.resetUrl, opts.appUrl)) throw new EmailPayloadError(template, ['resetUrl']);
      return <PasswordResetEmail p={p} />;
    }
    case 'PAYMENT_RECEIPT':
      return (
        <PaymentReceiptEmail
          p={parse(template, PaymentReceiptPayloadSchema, payload)}
          privacyUrl={privacyUrl}
        />
      );
    case 'CLASS_CANCELLED':
      return (
        <ClassCancelledEmail
          p={parse(template, ClassCancelledPayloadSchema, payload)}
          privacyUrl={privacyUrl}
        />
      );
    case 'PAYMENT_OVERDUE':
      return (
        <PaymentOverdueEmail
          p={parse(template, PaymentOverduePayloadSchema, payload)}
          portalUrl={new URL('/portal', opts.appUrl).toString()}
          privacyUrl={privacyUrl}
        />
      );
    case 'LEGAL_ACCEPTANCE': {
      const p = parse(template, LegalAcceptancePayloadSchema, payload);
      const bad = p.documents.findIndex((d) => !sameOrigin(d.url, opts.appUrl));
      if (bad >= 0) throw new EmailPayloadError(template, [`documents.${bad}.url`]);
      return <LegalAcceptanceEmail p={p} />;
    }
    case 'LEGAL_PRIVACY_UPDATE': {
      const p = parse(template, LegalPrivacyUpdatePayloadSchema, payload);
      if (!sameOrigin(p.privacyUrl, opts.appUrl)) {
        throw new EmailPayloadError(template, ['privacyUrl']);
      }
      return <LegalPrivacyUpdateEmail p={p} />;
    }
    case 'RETENTION_NOTICE':
      return (
        <RetentionNoticeEmail
          p={parse(template, RetentionNoticePayloadSchema, payload)}
          appUrl={new URL('/admin/datos-por-anonimizar', opts.appUrl).toString()}
        />
      );
  }
}

/** Renders the HTML and plain-text versions of an outbox row. Throws EmailPayloadError. */
export async function renderEmail(
  template: string,
  payload: unknown,
  opts: RenderOptions,
): Promise<RenderedEmail> {
  if (!isRenderable(template)) throw new EmailPayloadError(template, ['template']);
  const el = (
    <ReplyContext.Provider value={opts.canReply === true}>
      <AcademyNameContext.Provider value={opts.academyName ?? BRAND}>
        <BrandColorContext.Provider value={headerColor(opts.primaryColor)}>
          {element(template, payload, opts)}
        </BrandColorContext.Provider>
      </AcademyNameContext.Provider>
    </ReplyContext.Provider>
  );
  const [html, text] = await Promise.all([render(el), render(el, { plainText: true })]);
  return { html, text };
}

/**
 * F41 · link that confirms the email of a trial and creates its academy. Apart from the outbox
 * templates: there is no academy yet, so it carries the brand of the product.
 */
export async function renderTrialConfirmEmail(p: TrialConfirmEmailProps): Promise<RenderedEmail> {
  const el = (
    <AcademyNameContext.Provider value={PRODUCT.name}>
      <BrandColorContext.Provider value={headerColor(DEFAULT_ACADEMY_COLOR)}>
        <TrialConfirmEmail {...p} />
      </BrandColorContext.Provider>
    </AcademyNameContext.Provider>
  );
  const [html, text] = await Promise.all([render(el), render(el, { plainText: true })]);
  return { html, text };
}

/** PB14 · first access of the administrator of an academy created by the Panel (or a new link). */
export async function renderAcademyAccessEmail(p: AcademyAccessEmailProps): Promise<RenderedEmail> {
  const el = (
    <AcademyNameContext.Provider value={PRODUCT.name}>
      <BrandColorContext.Provider value={headerColor(DEFAULT_ACADEMY_COLOR)}>
        <AcademyAccessEmail {...p} />
      </BrandColorContext.Provider>
    </AcademyNameContext.Provider>
  );
  const [html, text] = await Promise.all([render(el), render(el, { plainText: true })]);
  return { html, text };
}
