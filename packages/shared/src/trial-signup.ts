import { z } from 'zod';
import { SignupInputSchema } from './signup.js';

/**
 * F41 · instant trial. The site (`POST /api/registro`, Turnstile checked) asks the pool to open a
 * trial: the API keeps the signup for 24 h and mails a link; opening it proves the email and
 * creates the academy. Server to server only (Bearer `TRIAL_SIGNUP_TOKEN`).
 */
export const TRIAL_SIGNUP_TTL_HOURS = 24;

/** 256-bit token, base64url. */
export const TRIAL_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** Page of the site the email links to; the token goes in the fragment (never in a log). */
export const TRIAL_CONFIRM_PATH = '/registro/confirmar';

/** IP of the visitor (the API only sees the site's server): for the limits, never stored. */
const visitorIp = z.union([z.ipv4(), z.ipv6()]).optional();

export const TrialSignupSchema = z
  .object({
    signup: SignupInputSchema.refine((s) => s.startMode === 'TRIAL', {
      message: 'only a trial is created at once',
    }),
    visitorIp,
  })
  .strict();
export type TrialSignupData = z.output<typeof TrialSignupSchema>;

export const TrialConfirmSchema = z
  .object({ token: z.string().regex(TRIAL_TOKEN_RE), visitorIp })
  .strict();
export type TrialConfirmData = z.output<typeof TrialConfirmSchema>;

/** `POST /trial-signups`. */
export interface TrialSignupDto {
  /** `sent`: the link is on its way. `created`: this signup already has its academy. */
  status: 'sent' | 'created';
  slug: string;
  /** https://<slug>.acadexy.app */
  url: string;
}

/** `POST /trial-signups/confirm`. */
export interface TrialConfirmDto {
  slug: string;
  url: string;
  /** One-use page where the administrator chooses the password; null = it was already opened. */
  passwordUrl: string | null;
}
