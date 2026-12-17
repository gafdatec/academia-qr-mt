import { randomUUID } from 'node:crypto';
import { renderTrialConfirmEmail } from '@alq/email';
import {
  type SignupInput,
  SignupInputSchema,
  slugifyAcademy,
  TRIAL_CONFIRM_PATH,
  TRIAL_DAYS,
  TRIAL_SIGNUP_TTL_HOURS,
  type TrialConfirmData,
  type TrialConfirmDto,
  type TrialSignupData,
  type TrialSignupDto,
} from '@alq/shared';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import {
  hashIdentity,
  type RateLimitRule,
  RateLimitService,
} from '../../common/rate-limit/rate-limit.service.js';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { MAIL_PROVIDER, type MailProvider } from '../../infra/mail/mail-provider.js';
import { AcademyDirectory } from '../../infra/prisma/academy-directory.service.js';
import { academyUrlOf, siteUrl } from '../../infra/prisma/academy-url.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { newOpaqueToken, sha256 } from '../auth/opaque-token.js';
import { TrialAcademyWriter } from './trial-academy.writer.js';

/** Per visitor (the site sends its IP) and per administrator's email. */
export const OPEN_PER_IP: RateLimitRule = { name: 'trial-ip', limit: 5, windowSeconds: 3_600 };
export const OPEN_PER_EMAIL: RateLimitRule = {
  name: 'trial-email',
  limit: 3,
  windowSeconds: 3_600,
};
export const CONFIRM_PER_IP: RateLimitRule = {
  name: 'trial-confirm',
  limit: 20,
  windowSeconds: 3_600,
};

interface OpenRow {
  result: 'OK' | 'CREATED' | 'SLUG_TAKEN' | 'TRIAL_USED' | 'DAILY_LIMIT';
  slug: string | null;
}
interface TakeRow {
  result: 'OK' | 'CREATED' | 'INVALID';
  slug: string | null;
  data: unknown;
}

/**
 * F41 · instant trial in two steps: `open` keeps the signup 24 h and mails a link; `confirm`
 * (the link was opened, so the email is real) creates the academy with its administrator. The
 * database functions `alq_trial_signup_*` decide the subdomain, the single use and what a trial
 * is: the API still has no write grant on `academies`.
 */
@Injectable()
export class TrialSignupsService {
  private readonly logger = new Logger(TrialSignupsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly directory: AcademyDirectory,
    private readonly limiter: RateLimitService,
    private readonly academies: TrialAcademyWriter,
    @Inject(MAIL_PROVIDER) private readonly mail: MailProvider,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async open({ signup, visitorIp }: TrialSignupData): Promise<TrialSignupDto> {
    const { access, brand, profile } = signup;
    if (visitorIp) await this.limit(OPEN_PER_IP, `ip:${visitorIp}`);
    await this.limit(OPEN_PER_EMAIL, hashIdentity(access.adminEmail));

    const { token, hash } = newOpaqueToken();
    const wanted = access.preferredSubdomain ?? proposedSlug(brand.shortName, brand.academyName);
    const [row] = await this.prisma.client.$queryRaw<OpenRow[]>`
      SELECT result, slug FROM public.alq_trial_signup_open(
        ${signup.submissionId}::uuid, ${wanted}, ${access.preferredSubdomain !== undefined},
        ${hash}, ${sha256(access.adminEmail)}, ${profile.documentNumber},
        ${JSON.stringify(signup)}::jsonb, ${TRIAL_SIGNUP_TTL_HOURS}::int,
        ${this.config.TRIAL_SIGNUPS_PER_DAY}::int)`;
    if (row?.result === 'SLUG_TAKEN') {
      throw new AppException(HttpStatus.CONFLICT, 'SUBDOMAIN_TAKEN', {
        detail: 'That subdomain belongs to another academy.',
      });
    }
    if (!row?.slug) {
      // The reason stays here: the answer must not say whether a document has an academy.
      this.logger.warn(`trial ${signup.submissionId} not opened (${row?.result ?? 'no answer'})`);
      throw new AppException(HttpStatus.CONFLICT, 'TRIAL_NOT_AVAILABLE', {
        detail: 'This signup must be handled by a person.',
      });
    }
    const url = academyUrlOf(this.config, row.slug);
    if (row.result === 'CREATED') return { status: 'created', slug: row.slug, url };
    await this.sendLink(signup, url, token, hash);
    return { status: 'sent', slug: row.slug, url };
  }

  async confirm(
    { token, visitorIp }: TrialConfirmData,
    meta: RequestMeta,
  ): Promise<TrialConfirmDto> {
    if (visitorIp) await this.limit(CONFIRM_PER_IP, `ip:${visitorIp}`);
    const academyId = randomUUID();
    const created = await this.academies.inNewAcademy(academyId, async (tx) => {
      const [row] = await tx.$queryRaw<TakeRow[]>`
        SELECT result, slug, data
        FROM public.alq_trial_signup_take(${sha256(token)}, ${academyId}::uuid, ${TRIAL_DAYS}::int)`;
      if (!row?.slug || row.result === 'INVALID') {
        throw new AppException(HttpStatus.BAD_REQUEST, 'INVALID_SIGNUP_TOKEN', {
          detail: 'The link is invalid or has expired.',
        });
      }
      if (row.result === 'CREATED') return { slug: row.slug, passwordToken: null };
      const signup = SignupInputSchema.parse(row.data);
      const passwordToken = await this.academies.fill(
        tx,
        academyId,
        {
          slug: row.slug,
          admin: { fullName: signup.access.adminName, email: signup.access.adminEmail },
          profile: signup.profile,
          origin: {
            name: signup.brand.academyName,
            status: 'TRIAL',
            source: 'site',
            submissionId: signup.submissionId,
            planOfInterest: signup.plan,
          },
        },
        meta,
      );
      return { slug: row.slug, passwordToken };
    });
    const { slug, passwordToken } = created;
    const url = academyUrlOf(this.config, slug);
    if (!passwordToken) return { slug, url, passwordUrl: null };
    // Somebody may have tried the address a moment ago: forget that it did not exist.
    await this.directory.forget(slug);
    this.logger.log(`trial academy ${academyId} created`);
    return { slug, url, passwordUrl: this.academies.passwordUrl(url, passwordToken) };
  }

  /** Signups nobody confirmed (daily maintenance of the pool). */
  async purgeExpired(): Promise<number> {
    const [row] = await this.prisma.client.$queryRaw<{ n: number }[]>`
      SELECT public.alq_trial_signups_purge() AS n`;
    return row?.n ?? 0;
  }

  /**
   * Sent at once and not through `email_outbox` (it belongs to an academy, and there is none).
   * If it fails the caller knows: the site then treats the signup as before F41.
   */
  private async sendLink(signup: SignupInput, url: string, token: string, hash: string) {
    const { access, brand } = signup;
    // In the fragment: it never reaches a server log nor a Referer header.
    const confirmUrl = `${siteUrl(this.config)}${TRIAL_CONFIRM_PATH}#${token}`;
    const rendered = await renderTrialConfirmEmail({
      firstName: access.adminName.split(/\s+/)[0] ?? access.adminName,
      academyName: brand.academyName,
      academyUrl: url,
      confirmUrl,
      trialDays: TRIAL_DAYS,
      expiresInHours: TRIAL_SIGNUP_TTL_HOURS,
    });
    try {
      await this.mail.send({
        outboxId: `trial-${hash.slice(0, 32)}`,
        template: 'TRIAL_CONFIRM',
        to: { email: access.adminEmail, name: access.adminName },
        subject: 'Confirma tu correo para crear tu academia en Acadexy',
        ...rendered,
      });
    } catch (cause) {
      this.logger.warn(`trial ${signup.submissionId}: the link was not sent`);
      throw new AppException(HttpStatus.SERVICE_UNAVAILABLE, 'SERVICE_UNAVAILABLE', {
        detail: 'The confirmation email could not be sent.',
        cause,
      });
    }
    if (this.config.NODE_ENV === 'development' && this.mail.name === 'log') {
      // Local only (nothing is mailed there): the one way to open the link.
      this.logger.debug(`trial link: ${confirmUrl}`);
    }
  }

  private async limit(rule: RateLimitRule, identity: string): Promise<void> {
    const { allowed, retryAfterSeconds } = await this.limiter.hit(rule, identity);
    if (allowed) return;
    throw new AppException(HttpStatus.TOO_MANY_REQUESTS, 'RATE_LIMITED', {
      detail: 'Too many signups. Try again later.',
      extensions: { retryAfter: retryAfterSeconds },
    });
  }
}

/**
 * Subdomain from the names when the person did not choose one. Up to 26 characters: with the
 * number of a repeated name it still fits the 30 of `preferredSubdomain` (the Panel reads it).
 */
export function proposedSlug(shortName: string, academyName: string): string {
  const fitting = (name: string) => slugifyAcademy(name).slice(0, 26).replace(/-+$/, '');
  const short = fitting(shortName);
  return short.length >= 3 ? short : fitting(`academia ${academyName}`);
}
