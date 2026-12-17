import { RENDERABLE_TEMPLATES } from '@alq/email';
import {
  BRAND,
  DEFAULT_ENABLED_EMAIL_TEMPLATES,
  INSTANCE_ID_RE,
  LICENSE_MAX_LENGTH,
  OFFLINE_MAX_AGE_HOURS_DEFAULT,
  PRODUCT,
  PROVISIONING_PUBLIC_KEY_RE,
} from '@alq/shared';
import { z } from 'zod';
import { licenseDeliveryEnvShape } from './env.license.js';
import { checkStorage, groupS3, isRailwayPrivateHost, storageEnvShape } from './env.storage.js';

export { isRailwayPrivateHost } from './env.storage.js';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

const booleanString = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

/**
 * Comma-separated email templates that are queued and sent (B11). `NONE` = no emails at all.
 * Only templates with a renderer in @alq/email are accepted.
 */
const emailTemplateList = z
  .string()
  .transform((value) =>
    value.trim().toUpperCase() === 'NONE'
      ? []
      : value
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
  )
  .pipe(z.array(z.enum(RENDERABLE_TEMPLATES)))
  .transform((list) => [...new Set(list)]);

/** B21-A: C0 controls (CR and LF included) and DEL never belong in a sender name. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching control characters is the point
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/**
 * Sender: `no-responder@dominio.pe` or `Nombre <no-responder@dominio.pe>` (the format of the
 * B1 `.env.example`). The display name, when present, wins over MAIL_FROM_NAME.
 */
const mailFrom = z
  .string()
  .trim()
  .max(200)
  .transform((value, ctx) => {
    const match = /^"?([^"<>]*?)"?\s*<([^<>\s]+)>$/.exec(value);
    const email = (match ? match[2] : value) ?? '';
    const name = match?.[1]?.trim() || undefined;
    if (!z.email().safeParse(email).success) {
      ctx.addIssue({ code: 'custom', message: 'must be an email or "Name <email>"' });
      return z.NEVER;
    }
    // B21-A MEDIO-02: no control characters (CR/LF…) in the display name.
    if (name !== undefined && CONTROL_CHARS.test(name)) {
      ctx.addIssue({
        code: 'custom',
        message: 'the name must not contain line breaks or control characters',
      });
      return z.NEVER;
    }
    return { email, name };
  });

const urlWithProtocols = (protocols: readonly string[], label: string) =>
  z
    .url({ message: `must be a valid ${label} URL` })
    .refine((value) => URL.canParse(value) && protocols.includes(new URL(value).protocol), {
      message: `must use ${protocols.join(' or ')}`,
    });

/**
 * Environment variables read by the API (B3 core + B4 auth).
 * Each later task adds ONLY the keys it uses (JWT in B4, QR keys in B8, Resend in B11...).
 * Unknown keys are ignored (stripped), never echoed.
 */
export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
    APP_URL: urlWithProtocols(['http:', 'https:'], 'http(s)'),
    LOG_LEVEL: z.enum(LOG_LEVELS).optional(),
    DATABASE_URL: urlWithProtocols(['postgres:', 'postgresql:'], 'PostgreSQL'),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(50).default(5),
    /**
     * B40 (ADR-0001): `dedicated` = one academy per installation (today's product; the
     * `X-Academy` header is ignored). `pool` = many academies: each request names its subdomain
     * in `X-Academy` and APP_URL is the base address (https://acadexy.app → https://<slug>.…).
     */
    TENANCY_MODE: z.enum(['dedicated', 'pool']).default('dedicated'),
    /**
     * Dedicated only: slug of the academy of this installation. Unset (normal) = the one named
     * INSTANCE_ID (deploy-db.mjs renames it), else `academia` (the provisional slug of B38).
     */
    DEPLOYMENT_ACADEMY_SLUG: z
      .string()
      .regex(/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/, { message: 'must be an academy slug' })
      .optional(),
    REDIS_URL: urlWithProtocols(['redis:', 'rediss:'], 'Redis'),
    REDIS_KEY_PREFIX: z
      .string()
      .regex(/^[a-z0-9_-]{1,20}:$/, { message: 'must look like "alq:"' })
      .default('alq:'),
    /**
     * Number of reverse-proxy hops to trust for client IPs (ignored when CLIENT_IP_HEADER is
     * set). Railway uses CLIENT_IP_HEADER instead (B14).
     */
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
    /**
     * B14 · Railway: `x-real-ip` = take the client IP from the header the Railway edge overwrites
     * on every request (forwarded unchanged by the web rewrite). Unset = TRUST_PROXY hops.
     */
    CLIENT_IP_HEADER: z.enum(['x-real-ip']).optional(),
    SWAGGER_ENABLED: booleanString.optional(),
    // ---- B4 · auth ----
    /** HMAC key for access JWTs (HS256). Generate with: openssl rand -base64 48 */
    JWT_ACCESS_SECRET: z.string().min(32, { message: 'must have at least 32 characters' }),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(3_600).default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
    // ---- B6/B14 · private file storage (student photos): env.storage.ts ----
    ...storageEnvShape,
    // ---- B8 · signed QR ----
    /**
     * Ed25519 private key = 32 random bytes, base64url (43 chars). Generate with:
     *   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
     * The public key is derived from it (GET /qr/public-key). Changing it invalidates every QR.
     */
    QR_SIGNING_PRIVATE_KEY: z
      .string()
      .regex(/^[A-Za-z0-9_-]{43}$/, { message: 'must be 32 bytes in base64url (43 characters)' }),
    // ---- B9 · offline sync ----
    /** Offline captures older than this (after the clock correction) are rejected. */
    OFFLINE_MAX_AGE_HOURS: z.coerce
      .number()
      .int()
      .min(1)
      .max(168)
      .default(OFFLINE_MAX_AGE_HOURS_DEFAULT),
    // ---- B10 · scheduled jobs ----
    /**
     * Bearer secret of `POST /cron/*` (billing run), sent by the scheduler (Railway cron
     * service). Unset = the cron endpoints answer 503. Generate with: openssl rand -base64 48
     */
    CRON_SECRET: z.string().min(32, { message: 'must have at least 32 characters' }).optional(),
    /**
     * B20: the previous `CRON_SECRET`, accepted too while it is rotated (runbook in
     * docs/deploy/railway.md §8). Remove it once no cron logs "previous secret" any more.
     */
    CRON_SECRET_PREVIOUS: z
      .string()
      .min(32, { message: 'must have at least 32 characters' })
      .optional(),
    // ---- B11 · email ----
    /**
     * `log` (development/tests: nothing leaves the API) or `resend` (production; B25, decision
     * 55: Resend replaced Mailtrap). To try real delivery locally use `resend` with a test key
     * and `delivered@resend.dev` as recipient.
     */
    MAIL_PROVIDER: z.enum(['log', 'resend']).default('log'),
    /** Resend API key (`re_…`, "Sending access" only, one domain). Server-only. */
    RESEND_API_KEY: z
      .string()
      .regex(/^re_\S{16,200}$/, { message: 'must be a Resend API key (re_…)' })
      .optional(),
    /** Sender address on the verified domain (required unless MAIL_PROVIDER=log). */
    MAIL_FROM: mailFrom.optional(),
    MAIL_FROM_NAME: z
      .string()
      .trim()
      .min(2)
      .max(80)
      .refine((v) => !CONTROL_CHARS.test(v), 'must not contain line breaks or control characters')
      .default(BRAND.name),
    MAIL_REPLY_TO: z.email().max(160).optional(),
    EMAIL_ENABLED_TEMPLATES: emailTemplateList.prefault(DEFAULT_ENABLED_EMAIL_TEMPLATES.join(',')),
    /** Send right after each commit and every 30 s in the API process (default: off in tests). */
    MAIL_AUTO_DISPATCH: booleanString.optional(),
    // ---- B17 · plans and subscription (decisions 33–36) ----
    /** This installation (one per academy). Required in production; the license must name it. */
    INSTANCE_ID: z
      .string()
      .regex(INSTANCE_ID_RE, { message: 'must look like "academia-x"' })
      .optional(),
    /** GafdaTec license public key: raw Ed25519, base64url (43 chars). Required in production. */
    LICENSE_PUBLIC_KEY: z
      .string()
      .regex(/^[A-Za-z0-9_-]{43}$/, { message: 'must be 32 bytes in base64url (43 characters)' })
      .optional(),
    /** Optional signed license activated at boot when newer than the current one. */
    LICENSE_TOKEN: z.string().trim().max(LICENSE_MAX_LENGTH).optional(),
    /**
     * "Mejorar plan": WhatsApp number (country code, digits only) and email of Acadexy sales
     * (Gafda E.I.R.L.; B25: contacto@acadexy.app, forwarded to Gafda's inbox).
     */
    SALES_CONTACT_WHATSAPP: z
      .string()
      .regex(/^\d{8,15}$/, { message: 'must be digits only, with country code' })
      .default(PRODUCT.whatsapp),
    SALES_CONTACT_EMAIL: z.email().max(160).default(PRODUCT.email),
    // ---- B30 · signed plan catalog (decision 64) ----
    /**
     * Where the daily maintenance job downloads the ACAT1 catalog published by the Panel Acadexy
     * (Pages Function of the site). https only; the signature is checked with LICENSE_PUBLIC_KEY,
     * so the host is never trusted. Without LICENSE_PUBLIC_KEY nothing is downloaded.
     */
    CATALOG_URL: z
      .url({ protocol: /^https$/, message: 'must be an https URL' })
      .max(200)
      .default('https://acadexy.app/api/catalogo'),
    // ---- F41 · instant trial (pool only) ----
    /**
     * Bearer secret of `POST /trial-signups*`, shared with the sales site (POOL_SIGNUP_TOKEN).
     * Unset = no instant trials (503): the site handles the signup by hand, as before.
     */
    TRIAL_SIGNUP_TOKEN: z
      .string()
      .min(32, { message: 'must have at least 32 characters' })
      .optional(),
    /** Trials opened in 24 h by everybody together: a brake on cost and abuse. */
    TRIAL_SIGNUPS_PER_DAY: z.coerce.number().int().min(1).max(1_000).default(30),
    /**
     * PB14 · public key (Ed25519, 32 bytes base64url) of the Panel Acadexy: it signs every request
     * to `/provisioning/*`. Only for a pool. Unset = those routes answer 503.
     */
    PROVISIONING_PUBLIC_KEY: z
      .string()
      .regex(PROVISIONING_PUBLIC_KEY_RE, { message: 'must be 32 bytes in base64url' })
      .optional(),
    /** Sales site, for the link of the email. Unset = APP_URL (https://acadexy.app). */
    SITE_URL: urlWithProtocols(['http:', 'https:'], 'http(s)').optional(),
    // ---- B32 · automatic license delivery (decision 66): env.license.ts ----
    ...licenseDeliveryEnvShape,
  })
  .superRefine((env, ctx) => {
    checkStorage(env, ctx);
    // B39: the tenant pool keeps the academy setting on each connection; a transaction pooler
    // (PgBouncer in transaction mode) would hand that setting to another client.
    if (/[?&]pgbouncer=true\b/i.test(env.DATABASE_URL)) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_URL'],
        message:
          'must be a direct connection (no transaction pooler: the academy is per connection)',
      });
    }
    if (env.TENANCY_MODE === 'pool') {
      // The plan of a pool academy lives in `academies` (Panel), never in an ALQL1 license.
      for (const key of [
        'DEPLOYMENT_ACADEMY_SLUG',
        'LICENSE_TOKEN',
        'LICENSE_DELIVERY_TOKEN',
      ] as const) {
        if (env[key]) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: 'is only for a dedicated installation (TENANCY_MODE=pool)',
          });
        }
      }
      if (URL.canParse(env.APP_URL) && new URL(env.APP_URL).pathname !== '/') {
        ctx.addIssue({
          code: 'custom',
          path: ['APP_URL'],
          message: 'must be an origin without a path with TENANCY_MODE=pool',
        });
      }
    } else {
      for (const key of ['TRIAL_SIGNUP_TOKEN', 'PROVISIONING_PUBLIC_KEY'] as const) {
        if (env[key]) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: 'is only for a pool (TENANCY_MODE=pool)',
          });
        }
      }
    }
    if (env.MAIL_PROVIDER !== 'log') {
      for (const key of ['RESEND_API_KEY', 'MAIL_FROM'] as const) {
        if (!env[key]) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `is required with MAIL_PROVIDER=${env.MAIL_PROVIDER}`,
          });
        }
      }
    }
    if (env.CRON_SECRET_PREVIOUS && env.CRON_SECRET_PREVIOUS === env.CRON_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['CRON_SECRET_PREVIOUS'],
        message: 'must differ from CRON_SECRET (it is the old value during a rotation)',
      });
    }
    if (env.CRON_SECRET_PREVIOUS && !env.CRON_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['CRON_SECRET_PREVIOUS'],
        message: 'requires CRON_SECRET (the new value)',
      });
    }
    if (env.NODE_ENV !== 'production') return;
    if (env.MAIL_PROVIDER !== 'resend') {
      ctx.addIssue({
        code: 'custom',
        path: ['MAIL_PROVIDER'],
        message: 'must be resend in production',
      });
    }
    if (!env.APP_URL.startsWith('https://')) {
      ctx.addIssue({ code: 'custom', path: ['APP_URL'], message: 'must use https in production' });
    }
    if (!env.REDIS_URL.startsWith('rediss://') && !isRailwayPrivateHost(env.REDIS_URL)) {
      ctx.addIssue({
        code: 'custom',
        path: ['REDIS_URL'],
        message: 'must use TLS (rediss://) in production, except on the Railway private network',
      });
    }
    if (
      env.JWT_ACCESS_SECRET.length < 48 ||
      /dev-only|change-me|example/i.test(env.JWT_ACCESS_SECRET)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_ACCESS_SECRET'],
        message: 'must be a random production secret (>= 48 characters, not a placeholder)',
      });
    }
    for (const key of ['CRON_SECRET', 'INSTANCE_ID', 'LICENSE_PUBLIC_KEY'] as const) {
      if (!env[key])
        ctx.addIssue({ code: 'custom', path: [key], message: 'is required in production' });
    }
    if (env.SWAGGER_ENABLED === true) {
      ctx.addIssue({
        code: 'custom',
        path: ['SWAGGER_ENABLED'],
        message: 'Swagger must not be enabled in production',
      });
    }
  })
  .transform((raw) => {
    const { S3, rest: env } = groupS3(raw);
    return {
      ...env,
      LOG_LEVEL: env.LOG_LEVEL ?? (env.NODE_ENV === 'production' ? 'info' : 'debug'),
      SWAGGER_ENABLED: env.SWAGGER_ENABLED ?? env.NODE_ENV === 'development',
      MAIL_AUTO_DISPATCH: env.MAIL_AUTO_DISPATCH ?? env.NODE_ENV !== 'test',
      MAIL_FROM: env.MAIL_FROM?.email,
      MAIL_FROM_NAME: env.MAIL_FROM?.name ?? env.MAIL_FROM_NAME,
      /** B17: development and tests without INSTANCE_ID use a fixed local id. */
      INSTANCE_ID: env.INSTANCE_ID ?? 'local-dev',
      /** Bucket settings, grouped (null unless STORAGE_DRIVER=s3); never logged. */
      S3,
    };
  });

export type AppConfig = Readonly<z.output<typeof envSchema>>;
export type RawEnv = Record<string, string | undefined>;

export class InvalidEnvironmentError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid environment configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'InvalidEnvironmentError';
  }
}

/**
 * Validates the environment. Error messages list ONLY key names and rules, never values
 * (values can be secrets such as database passwords).
 */
export function loadConfig(source: RawEnv = process.env): AppConfig {
  // Treat empty strings as "not set" so `.env` placeholders like `KEY=` fall back to defaults.
  const cleaned = Object.fromEntries(
    Object.entries(source).filter(([, value]) => value !== undefined && value !== ''),
  );
  const result = envSchema.safeParse(cleaned);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => {
      const key = issue.path.join('.') || '(root)';
      const message = issue.code === 'invalid_type' ? 'is required' : issue.message;
      return `${key}: ${message}`;
    });
    throw new InvalidEnvironmentError(problems);
  }
  return Object.freeze(result.data);
}
