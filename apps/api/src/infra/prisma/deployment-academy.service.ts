import { runGlobal, runInAcademy } from '@alq/database';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.schema.js';
import { PrismaService } from './prisma.service.js';

/** Slug the B38 migration gave to the academy of an existing installation. */
const PROVISIONAL_SLUG = 'academia';

/**
 * B39 (ADR-0001 §4) · the academy of a DEDICATED installation: of every request and of work
 * outside a request (boot tasks, the background email dispatcher). Resolved once by slug through
 * `alq_academy_id()`, which does not depend on RLS: DEPLOYMENT_ACADEMY_SLUG when set, else
 * INSTANCE_ID (its subdomain, set by deploy-db.mjs), else the provisional slug. A failed lookup
 * (database down) is retried on the next call. B40: a pool has no deployment academy (`id()`
 * rejects, `peek()` is null); its background work runs per academy (B41).
 */
@Injectable()
export class DeploymentAcademy {
  private resolved: string | null = null;
  private pending: Promise<string> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** The academy id (uuid). Rejects when the slug does not exist or the database is down. */
  id(): Promise<string> {
    if (this.resolved) return Promise.resolve(this.resolved);
    this.pending ??= this.lookup().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  /** The cached id or null when it was never resolved (never touches the database). */
  peek(): string | null {
    return this.resolved;
  }

  /** Runs `fn` in the scope of the deployment academy. */
  async run<T>(fn: () => Promise<T>): Promise<T> {
    const id = await this.id();
    return runInAcademy(id, fn);
  }

  private async lookup(): Promise<string> {
    const { TENANCY_MODE, DEPLOYMENT_ACADEMY_SLUG: fixed, INSTANCE_ID } = this.config;
    if (TENANCY_MODE === 'pool') throw new Error('a pool has no deployment academy');
    const slug = fixed ?? INSTANCE_ID;
    const fallback = fixed ?? PROVISIONAL_SLUG;
    const rows = await runGlobal(
      'deployment academy lookup',
      () =>
        this.prisma.client.$queryRaw<{ id: string | null }[]>`
        SELECT coalesce(public.alq_academy_id(${slug}), public.alq_academy_id(${fallback}))::text AS id`,
    );
    const id = rows[0]?.id;
    if (!id) throw new Error(`deployment academy "${slug}" does not exist`);
    this.resolved = id;
    return id;
  }
}
