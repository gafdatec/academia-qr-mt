import {
  CATALOG_MAX_LENGTH,
  type CatalogPayload,
  type CatalogRefreshResult,
  catalogEntriesOn,
  catalogTrialLimit,
  limaToday,
  PLAN_CATALOG,
  type PlanCatalogEntry,
  parseCatalog,
  type ScheduledPriceDto,
  scheduledPricesAfter,
  TRIAL_STUDENT_LIMIT,
  verifyCatalogSignature,
} from '@alq/shared';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleInit,
} from '@nestjs/common';
import { Clock } from '../../infra/clock/clock.js';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

/** Download of `CATALOG_URL`; replaced in the tests (no network). Returns the body or throws. */
export type CatalogFetcher = (url: string) => Promise<string>;
export const CATALOG_FETCHER = Symbol('CATALOG_FETCHER');

const TIMEOUT_MS = 10_000;
/** The site answers `{ ok, token, … }`; the token is at most CATALOG_MAX_LENGTH characters. */
const MAX_BODY_BYTES = CATALOG_MAX_LENGTH + 8_192;

/** Real download: https, no redirects, 10 s, size capped before parsing. */
export const fetchCatalog: CatalogFetcher = async (url) => {
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP_${res.status}`);
  const length = Number(res.headers.get('content-length') ?? 0);
  if (length > MAX_BODY_BYTES) throw new Error('TOO_LARGE');
  const body = await res.text();
  if (body.length > MAX_BODY_BYTES) throw new Error('TOO_LARGE');
  return body;
};

/** Token of the site's answer (`{ ok: true, token }`), or null. */
export function tokenOf(body: string): string | null {
  try {
    const json = JSON.parse(body) as { token?: unknown } | null;
    return typeof json?.token === 'string' ? json.token : null;
  } catch {
    return null;
  }
}

/**
 * B30 (decision 64) · the plan catalog published by the Panel Acadexy (ACAT1). The last accepted
 * one lives in `plan_catalog_state` and in memory (loaded at boot): prices and limits of "Mi plan"
 * and the free-trial limit (Básico, decision 52). A downloaded catalog is accepted only if the
 * signature matches LICENSE_PUBLIC_KEY and its version is higher (never a rollback). Without a
 * catalog everything falls back to the built-in PLAN_CATALOG. The limit of a paid academy always
 * comes from its license, never from here.
 */
@Injectable()
export class PlanCatalogService implements OnModuleInit, OnApplicationBootstrap {
  private readonly logger = new Logger(PlanCatalogService.name);
  private accepted: CatalogPayload | null = null;
  /** False until the state row was read (the API also boots with the database down). */
  private loaded = false;
  private loading: Promise<void> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CATALOG_FETCHER) private readonly fetcher: CatalogFetcher,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.load().catch(() => {
      this.logger.warn('plan catalog not loaded at boot (database unavailable); retrying later');
    });
  }

  /** Production: a new installation does not wait for the daily job (never blocks the boot). */
  onApplicationBootstrap(): void {
    if (this.config.NODE_ENV !== 'production') return;
    void this.refresh().catch(() => undefined);
  }

  /** Reads the accepted catalog from the database into memory. */
  async load(): Promise<void> {
    const row = await this.prisma.client.planCatalogState.findUnique({
      where: { id: 1 },
      select: { token: true },
    });
    const parsed = row?.token ? parseCatalog(row.token) : null;
    this.accepted = parsed?.payload ?? null;
    this.loaded = true;
  }

  /** Readers are synchronous: if the boot could not read the row, read it in the background. */
  private ensureLoaded(): void {
    if (this.loaded || this.loading) return;
    this.loading = this.load()
      .catch(() => undefined)
      .finally(() => {
        this.loading = null;
      });
  }

  /** Daily maintenance job: download, check and keep the catalog if it is newer. */
  async refresh(): Promise<CatalogRefreshResult> {
    const result = await this.check();
    await this.prisma.client.planCatalogState.update({
      where: { id: 1 },
      data: { checkedAt: this.clock.now(), lastResult: result.result },
    });
    if (result.result === 'ACCEPTED') {
      this.logger.log(`plan catalog v${result.catalogVersion} accepted`);
    } else if (result.result !== 'UNCHANGED') {
      this.logger.warn(`plan catalog not accepted: ${result.result}`);
    }
    return result;
  }

  private async check(): Promise<CatalogRefreshResult> {
    if (!this.loaded) await this.load();
    const current = this.accepted?.catalogVersion ?? null;
    const publicKey = this.config.LICENSE_PUBLIC_KEY;
    if (!publicKey) return { result: 'DISABLED', catalogVersion: current };
    let body: string;
    try {
      body = await this.fetcher(this.config.CATALOG_URL);
    } catch {
      return { result: 'UNAVAILABLE', catalogVersion: current };
    }
    const token = tokenOf(body);
    const parsed = token ? parseCatalog(token) : null;
    if (!token || !parsed || !(await verifyCatalogSignature(parsed, publicKey))) {
      return { result: 'INVALID', catalogVersion: current };
    }
    const version = parsed.payload.catalogVersion;
    if (current !== null && version === current)
      return { result: 'UNCHANGED', catalogVersion: current };
    if (current !== null && version < current) return { result: 'OLDER', catalogVersion: current };
    // Compare-and-set: a concurrent run that stored a higher version wins.
    const saved = await this.prisma.client.planCatalogState.updateMany({
      where: { id: 1, OR: [{ catalogVersion: null }, { catalogVersion: { lt: version } }] },
      data: { catalogVersion: version, token, acceptedAt: this.clock.now() },
    });
    if (saved.count !== 1) {
      await this.load();
      return { result: 'OLDER', catalogVersion: this.accepted?.catalogVersion ?? current };
    }
    this.accepted = parsed.payload;
    return { result: 'ACCEPTED', catalogVersion: version };
  }

  private today(): string {
    return limaToday(this.clock.now());
  }

  version(): number | null {
    this.ensureLoaded();
    return this.accepted?.catalogVersion ?? null;
  }

  /** Catalog in force today (Lima): the accepted one or the built-in PLAN_CATALOG. */
  entries(): readonly PlanCatalogEntry[] {
    this.ensureLoaded();
    return this.accepted ? catalogEntriesOn(this.accepted, this.today()) : PLAN_CATALOG;
  }

  /** Published price changes that start after today ("Desde el …"). */
  scheduled(): ScheduledPriceDto[] {
    this.ensureLoaded();
    return this.accepted ? scheduledPricesAfter(this.accepted, this.today()) : [];
  }

  /** Free-trial limit: Básico of the accepted catalog (also for trials in progress). */
  trialLimit(): number {
    this.ensureLoaded();
    return (this.accepted && catalogTrialLimit(this.accepted)) ?? TRIAL_STUDENT_LIMIT;
  }
}
