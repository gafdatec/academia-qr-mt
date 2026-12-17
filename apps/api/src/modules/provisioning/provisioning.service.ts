import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { Prisma } from '@alq/database';
import { renderAcademyAccessEmail } from '@alq/email';
import {
  ACCESS_LINK_TTL_HOURS,
  PROVISIONING_LOGO_MAX_BYTES,
  type ProvisionAcademy,
  type ProvisionedAcademyDto,
  type ProvisionedBrand,
  type ProvisionedListDto,
  type ProvisionedState,
  type ProvisionResultDto,
  type PurgeAcademy,
  type PurgeResultDto,
} from '@alq/shared';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { MAIL_PROVIDER, type MailProvider } from '../../infra/mail/mail-provider.js';
import { AcademyDirectory } from '../../infra/prisma/academy-directory.service.js';
import { academyUrlOf } from '../../infra/prisma/academy-url.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { detectImageType, EXTENSION_BY_TYPE } from '../../infra/storage/image.js';
import {
  academyObjectKey,
  type ObjectStorage,
  PHOTO_STORAGE,
} from '../../infra/storage/object-storage.js';
import { AuditService } from '../audit/audit.service.js';
import { SubscriptionService } from '../subscription/subscription.service.js';
import { TrialAcademyWriter } from '../trial-signups/trial-academy.writer.js';
import { conflict, ProvisioningStore } from './provisioning.store.js';

type Tx = Prisma.TransactionClient;
type Academy = ProvisionedAcademyDto;

/** The Panel is not a user of the academy: its changes are signed by nobody of the staff. */
const PANEL = { userId: null, role: null };

const STATE_FIELDS = [
  'status',
  'plan',
  'studentLimit',
  'paidUntil',
  'addons',
  'emailsEnabled',
] as const;
const BRAND_FIELDS = [
  'name',
  'shortName',
  'initials',
  'subtitle',
  'primaryColor',
  'province',
  'replyTo',
] as const;

/**
 * PB14 (ADR-0001 §6, phase 7) · what the Panel Acadexy orders about the academies of this pool.
 * Every change runs in the scope of its academy, leaves a row in the academy's own audit log and
 * clears the caches, so it is visible in the next request instead of a minute later.
 */
@Injectable()
export class ProvisioningService {
  private readonly logger = new Logger(ProvisioningService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly store: ProvisioningStore,
    private readonly directory: AcademyDirectory,
    private readonly subscription: SubscriptionService,
    private readonly writer: TrialAcademyWriter,
    private readonly audit: AuditService,
    @Inject(PHOTO_STORAGE) private readonly storage: ObjectStorage,
    @Inject(MAIL_PROVIDER) private readonly mail: MailProvider,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async list(): Promise<ProvisionedListDto> {
    return { items: await this.store.list() };
  }

  get(id: string): Promise<Academy> {
    return this.store.get(id);
  }

  async create(input: ProvisionAcademy, meta: RequestMeta): Promise<ProvisionResultDto> {
    const admin = { ...input.admin, email: input.admin.email.toLowerCase() };
    const done = await this.writer.inNewAcademy(input.academyId, async (tx) => {
      const row = await this.store.create(tx, input);
      if (!row.created) return { ...row, token: null };
      const token = await this.writer.fill(
        tx,
        input.academyId,
        {
          slug: input.slug,
          admin,
          profile: input.profile,
          origin: { name: input.brand.name, status: input.state.status, source: 'panel' },
          linkMinutes: ACCESS_LINK_TTL_HOURS * 60,
        },
        meta,
      );
      return { ...row, token };
    });
    if (done.created) await this.directory.forget(input.slug);
    const academy = await this.store.get(done.id);
    const accessEmailSent = done.token ? await this.sendAccess(academy, admin, done.token) : false;
    if (done.created) this.logger.log(`academy ${done.id} created by the panel`);
    return { academy, created: done.created, accessEmailSent };
  }

  setState(id: string, state: ProvisionedState): Promise<Academy> {
    return this.change(id, STATE_FIELDS, state, (tx) => this.store.state(tx, id, state));
  }

  setBrand(id: string, input: ProvisionedBrand): Promise<Academy> {
    const brand = { ...input, primaryColor: input.primaryColor.toLowerCase() };
    return this.change(id, BRAND_FIELDS, brand, (tx) => this.store.brand(tx, id, brand));
  }

  async setLogo(id: string, body: unknown): Promise<Academy> {
    const type = Buffer.isBuffer(body) ? detectImageType(body) : null;
    if (!Buffer.isBuffer(body) || !type || body.length > PROVISIONING_LOGO_MAX_BYTES) {
      throw new AppException(HttpStatus.BAD_REQUEST, 'INVALID_IMAGE', {
        detail: `The logo must be a JPG, PNG or WebP of up to ${PROVISIONING_LOGO_MAX_BYTES} bytes.`,
      });
    }
    return this.inAcademy(id, async () => {
      const key = academyObjectKey(`brand/${randomUUID()}.${EXTENSION_BY_TYPE[type]}`);
      await this.storage.put(key, body, type);
      try {
        return await this.replaceLogo(id, key);
      } catch (error) {
        await this.removeQuietly(key);
        throw error;
      }
    });
  }

  removeLogo(id: string): Promise<Academy> {
    return this.inAcademy(id, () => this.replaceLogo(id, null));
  }

  /** A new link for the administrator: the first one expired or never arrived. */
  async resendAccess(id: string): Promise<{ sent: boolean }> {
    const academy = await this.store.get(id);
    if (academy.status === 'DELETING') throw conflict('DELETING', 'The academy is being deleted.');
    const link = await this.run(academy, () =>
      this.prisma.client.$transaction(async (client) => {
        const tx = client as unknown as Tx;
        const user = await tx.user.findFirst({
          where: {
            role: 'SYSTEM_ADMIN',
            status: { not: 'INACTIVE' },
            deletedAt: null,
            email: { not: null },
          },
          orderBy: { createdAt: 'asc' },
          select: { id: true, email: true, firstName: true, lastName: true },
        });
        if (!user?.email) throw conflict('NO_ADMIN', 'The academy has no active administrator.');
        await this.audit.record(tx, PANEL, {
          action: 'UPDATE',
          entity: 'user',
          entityId: user.id,
          after: { accessLink: 'sent by Acadexy' },
        });
        const token = await this.writer.passwordToken(tx, user.id, ACCESS_LINK_TTL_HOURS * 60);
        return {
          admin: { fullName: `${user.firstName} ${user.lastName}`, email: user.email },
          token,
        };
      }),
    );
    return { sent: await this.sendAccess(academy, link.admin, link.token) };
  }

  /**
   * File of the academy (same format as scripts/academy.mjs), complete and checked before the
   * first byte leaves. It holds personal data of minors: the caller deletes it with `done`.
   */
  async export(id: string, redact: boolean): Promise<{ path: string; done: () => Promise<void> }> {
    const academy = await this.store.get(id);
    const dir = await mkdtemp(join(tmpdir(), 'alq-export-'));
    const done = () => rm(dir, { recursive: true, force: true });
    try {
      const path = join(dir, 'academy.ndjson.gz');
      await this.run(academy, () => this.store.exportTo(path, academy.slug, redact));
      this.logger.log(`academy ${id} exported${redact ? ' without credentials' : ''}`);
      return { path, done };
    } catch (error) {
      await done();
      throw error;
    }
  }

  /** Marked: the subdomain answers 404 at once. Unmarked: suspended until its state arrives. */
  async mark(id: string, deleting: boolean): Promise<Academy> {
    const academy = await this.store.get(id);
    await this.run(academy, async () => {
      await this.store.mark(this.prisma.client, id, deleting);
      await this.forget(academy);
    });
    this.logger.log(`academy ${id} ${deleting ? 'marked for deletion' : 'kept'}`);
    return this.store.get(id);
  }

  async purge(id: string, input: PurgeAcademy): Promise<PurgeResultDto> {
    const academy = await this.store.get(id);
    const rows = await this.run(academy, async () => {
      const deleted = await this.store.purge(id, input, () => this.storage.removeAcademy());
      await this.forget(academy);
      return deleted;
    });
    this.logger.log(`academy ${id} deleted (${rows} rows)`);
    return { rows };
  }

  /** One write + its audit row (only what changed) + caches. Nothing different = nothing done. */
  private async change(
    id: string,
    fields: readonly (keyof Academy)[],
    next: ProvisionedState | ProvisionedBrand,
    write: (tx: Tx) => Promise<void>,
  ): Promise<Academy> {
    return this.inAcademy(id, async (before) => {
      const values = next as Record<string, unknown>;
      const changed = fields.filter((f) => !isDeepStrictEqual(before[f], values[f]));
      if (changed.length === 0) return before;
      const pick = (from: Record<string, unknown>) =>
        Object.fromEntries(changed.map((f) => [f, from[f]]));
      await this.prisma.client.$transaction(async (client) => {
        const tx = client as unknown as Tx;
        await write(tx);
        await this.audit.record(tx, PANEL, {
          action: 'UPDATE',
          entity: 'academy',
          entityId: id,
          before: pick(before),
          after: pick(values),
        });
      });
      await this.forget(before);
      return this.store.get(id);
    });
  }

  private async replaceLogo(id: string, key: string | null): Promise<Academy> {
    const previous = await this.prisma.client.$transaction(async (client) => {
      const tx = client as unknown as Tx;
      const row = await tx.academy.findUnique({ where: { id }, select: { logoPath: true } });
      await this.store.logo(tx, id, key);
      await this.audit.record(tx, PANEL, {
        action: 'UPDATE',
        entity: 'academy',
        entityId: id,
        before: { logo: row?.logoPath ? 'set' : null },
        after: { logo: key ? 'set' : null },
      });
      return row?.logoPath ?? null;
    });
    if (previous) await this.removeQuietly(previous);
    return this.store.get(id);
  }

  private async removeQuietly(key: string): Promise<void> {
    await this.storage.remove([key]).catch(() => {
      this.logger.warn('an old logo could not be removed from the storage');
    });
  }

  private async inAcademy<T>(id: string, fn: (academy: Academy) => Promise<T>): Promise<T> {
    const academy = await this.store.get(id);
    return this.run(academy, () => fn(academy));
  }

  private run<T>(academy: Academy, fn: () => Promise<T>): Promise<T> {
    return this.directory.run({ id: academy.id, slug: academy.slug, name: academy.name }, fn);
  }

  /** In the scope of the academy: plan and suspension, and its subdomain. */
  private async forget(academy: Academy): Promise<void> {
    await this.subscription.invalidate();
    await this.directory.forget(academy.slug);
  }

  /** The academy exists whatever happens to the email: the Panel offers to send it again. */
  private async sendAccess(
    academy: Academy,
    admin: { fullName: string; email: string },
    token: string,
  ): Promise<boolean> {
    const academyUrl = academyUrlOf(this.config, academy.slug);
    const rendered = await renderAcademyAccessEmail({
      firstName: admin.fullName.split(/\s+/)[0] ?? admin.fullName,
      academyName: academy.name,
      academyUrl,
      passwordUrl: this.writer.passwordUrl(academyUrl, token),
      username: admin.email,
      expiresInHours: ACCESS_LINK_TTL_HOURS,
    });
    try {
      await this.mail.send({
        outboxId: `access-${randomUUID()}`,
        template: 'ACADEMY_ACCESS',
        to: { email: admin.email, name: admin.fullName },
        subject: `Tu acceso a ${academy.name} en Acadexy`,
        ...rendered,
      });
      return true;
    } catch {
      this.logger.warn(`academy ${academy.id}: the access email was not sent`);
      return false;
    }
  }
}
