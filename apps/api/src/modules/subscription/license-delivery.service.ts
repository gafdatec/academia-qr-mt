import {
  type LicenseAck,
  type LicenseDeliveryEnvelope,
  LicenseDeliveryEnvelopeSchema,
  type LicensePullResult,
  openLicense,
  parseLicense,
} from '@alq/shared';
import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception.js';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { DeploymentAcademy } from '../../infra/prisma/deployment-academy.service.js';
import { LicenseActivationService } from './license-activation.service.js';

/** One call to the site; replaced in the tests (no network). Throws on network errors. */
export type LicenseDeliveryFetcher = (
  url: string,
  request: { method: 'GET' | 'POST'; token: string; body?: string },
) => Promise<{ status: number; body: string }>;
export const LICENSE_DELIVERY_FETCHER = Symbol('LICENSE_DELIVERY_FETCHER');

const TIMEOUT_MS = 10_000;
const MAX_BODY_BYTES = 32_768;

/** Real call: https, no redirects, 10 s, body capped; the token goes only in the header. */
export const fetchLicenseDelivery: LicenseDeliveryFetcher = async (url, request) => {
  const res = await fetch(url, {
    method: request.method,
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${request.token}`,
      ...(request.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: request.body,
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const length = Number(res.headers.get('content-length') ?? 0);
  if (length > MAX_BODY_BYTES) throw new Error('TOO_LARGE');
  const body = await res.text();
  if (body.length > MAX_BODY_BYTES) throw new Error('TOO_LARGE');
  return { status: res.status, body };
};

const result = (
  code: LicensePullResult['result'],
  extra: Partial<LicensePullResult> = {},
): LicensePullResult => ({
  result: code,
  licenseId: null,
  code: null,
  acknowledged: false,
  ...extra,
});

/** Envelope of the site's answer (`{ ok: true, envelope }`) for this installation, or null. */
export function envelopeOf(body: string, instanceId: string): LicenseDeliveryEnvelope | null {
  try {
    const json = JSON.parse(body) as { envelope?: unknown } | null;
    const parsed = LicenseDeliveryEnvelopeSchema.safeParse(json?.envelope);
    return parsed.success && parsed.data.instanceId === instanceId ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * B32 (decision 66) · pulls the license the Panel Acadexy sealed for this installation
 * (`LICENSE_DELIVERY_URL?instance=<INSTANCE_ID>`, Bearer LICENSE_DELIVERY_TOKEN), opens it,
 * activates it like LICENSE_TOKEN (signature, instance, anti-rollback, same customer) and tells
 * the site what happened so the panel closes its task. Runs in the daily maintenance job and once
 * at boot in production. Never logs the token or the license.
 */
@Injectable()
export class LicenseDeliveryService implements OnApplicationBootstrap {
  private readonly logger = new Logger(LicenseDeliveryService.name);

  constructor(
    private readonly activation: LicenseActivationService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(LICENSE_DELIVERY_FETCHER) private readonly fetcher: LicenseDeliveryFetcher,
    private readonly deployment: DeploymentAcademy,
  ) {}

  /** Production: a new license reaches a new installation without waiting for the daily job. */
  onApplicationBootstrap(): void {
    if (this.config.NODE_ENV !== 'production') return;
    // B39: outside a request → the deployment academy.
    void this.deployment.run(() => this.check()).catch(() => undefined);
  }

  async check(): Promise<LicensePullResult> {
    const token = this.config.LICENSE_DELIVERY_TOKEN;
    if (!token) return result('DISABLED');
    const url = `${this.config.LICENSE_DELIVERY_URL}?instance=${encodeURIComponent(this.config.INSTANCE_ID)}`;
    let answer: { status: number; body: string };
    try {
      answer = await this.fetcher(url, { method: 'GET', token });
    } catch {
      return this.report(result('UNAVAILABLE'));
    }
    if (answer.status === 404) return result('NONE');
    if (answer.status === 401) return this.report(result('INVALID'));
    if (answer.status !== 200) return this.report(result('UNAVAILABLE'));
    const envelope = envelopeOf(answer.body, this.config.INSTANCE_ID);
    if (!envelope) return this.report(result('INVALID'));
    let license: string;
    try {
      license = await openLicense(envelope, token);
    } catch {
      return this.report(
        await this.acknowledge(url, token, {
          licenseId: envelope.licenseId,
          result: 'REJECTED',
          code: 'DELIVERY_UNREADABLE',
        }),
      );
    }
    // The envelope must carry the license it names (the seal binds the id, the signature the rest).
    if (parseLicense(license)?.payload.licenseId !== envelope.licenseId) {
      return this.report(
        await this.acknowledge(url, token, {
          licenseId: envelope.licenseId,
          result: 'REJECTED',
          code: 'LICENSE_INVALID',
        }),
      );
    }
    let ack: LicenseAck;
    try {
      const done = await this.activation.activateFromSystem(license, 'DELIVERY');
      ack = { licenseId: envelope.licenseId, result: done.result, code: null };
    } catch (error) {
      if (!(error instanceof AppException)) throw error;
      ack = { licenseId: envelope.licenseId, result: 'REJECTED', code: error.code };
    }
    return this.report(await this.acknowledge(url, token, ack));
  }

  /** Tells the site (best effort: the license is already applied or refused here). */
  private async acknowledge(
    url: string,
    token: string,
    ack: LicenseAck,
  ): Promise<LicensePullResult> {
    let acknowledged = false;
    try {
      const res = await this.fetcher(url, { method: 'POST', token, body: JSON.stringify(ack) });
      acknowledged = res.status === 200;
    } catch {
      acknowledged = false;
    }
    return result(ack.result, { licenseId: ack.licenseId, code: ack.code, acknowledged });
  }

  private report(r: LicensePullResult): LicensePullResult {
    if (r.result === 'ACTIVATED') this.logger.log('license delivered and activated');
    else if (r.result !== 'UNCHANGED') {
      this.logger.warn(`license delivery: ${r.result}${r.code ? ` (${r.code})` : ''}`);
    }
    return r;
  }
}
