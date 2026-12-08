import { execFileSync } from 'node:child_process';
import { createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type CatalogPayload,
  CatalogPayloadSchema,
  type ComputedState,
  catalogSigningMessage,
  formatCatalog,
  LEGAL_PARAMS,
  type LegalParams,
} from '@alq/shared';
import { Injectable } from '@nestjs/common';
import { SubscriptionService } from '../../src/modules/subscription/subscription.service.js';

/**
 * `createTestApp({ realSubscription: true })` (B24): the real service, except that the free
 * trial has no student limit. The e2e database is shared by every suite (hundreds of students),
 * so the 80-student trial limit would reject creates at random; the suites that test a limit
 * spy `currentLimit`, `licenseIn` or `trialStudentLimit` themselves.
 */
@Injectable()
export class NoTrialLimitSubscription extends SubscriptionService {
  override trialStudentLimit(): number | null {
    return null;
  }
}

/**
 * Default of `createTestApp` (B17): the guard always sees an ACTIVE subscription, so suites that
 * move their clock far ahead are never suspended. Limits and status still use the real service
 * (without the trial limit, see {@link NoTrialLimitSubscription}).
 */
@Injectable()
export class AlwaysActiveSubscription extends NoTrialLimitSubscription {
  override async stateNow(): Promise<ComputedState> {
    return { state: 'ACTIVE', reason: null, accessUntil: '9999-12-31' };
  }
}

/** Fixed Ed25519 seed of the e2e "GafdaTec" license key; never used outside tests. */
const TEST_LICENSE_SEED = Buffer.from('e2e-only-license-seed-0123456789').toString('hex');
const PKCS8_ED25519_PREFIX = '302e020100300506032b657004220420';

const privateKey = createPrivateKey({
  key: Buffer.from(PKCS8_ED25519_PREFIX + TEST_LICENSE_SEED, 'hex'),
  format: 'der',
  type: 'pkcs8',
});

export const TEST_LICENSE_PUBLIC_KEY =
  createPublicKey(privateKey).export({ format: 'jwk' }).x ?? '';
export const TEST_INSTANCE_ID = 'e2e-instance';

/** Complete Gafda values for the templates (production still has some pending: null). */
export const TEST_LEGAL_PARAMS: LegalParams = {
  provider: {
    ...LEGAL_PARAMS.provider,
    address: 'Av. Prueba 100, Lima',
    supportHours: 'de lunes a viernes de 9:00 a 18:00',
    courtCity: 'Lima',
  },
  terms: {
    ...LEGAL_PARAMS.terms,
    pricesIgv: 'incluyen IGV',
    railwayLocation: 'Estados Unidos',
    mailtrapLocation: 'Estados Unidos',
    resendLocation: 'Estados Unidos',
    retentionAfterLeaving: '2 años',
  },
};

let keyFile: string | null = null;
function testKeyFile(): string {
  if (keyFile) return keyFile;
  const dir = mkdtempSync(join(tmpdir(), 'alq-license-'));
  keyFile = join(dir, 'gafdatec-test.pem');
  writeFileSync(keyFile, privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600 });
  return keyFile;
}

export interface IssueOptions {
  plan?: 'BASIC' | 'STANDARD' | 'MULTISITE';
  paidUntil: string;
  startsAt?: string;
  instance?: string;
  limit?: number | 'none';
  customer: string;
  issuedAt?: string;
  licenseId?: string;
}

/** Issues a license with the real `scripts/license/issue-license.mjs` and the test key. */
export function issueLicense(o: IssueOptions): string {
  const script = join(import.meta.dirname, '../../../../scripts/license/issue-license.mjs');
  const args = [
    script,
    '--key',
    testKeyFile(),
    '--instance',
    o.instance ?? TEST_INSTANCE_ID,
    '--academy',
    'Academia E2E',
    '--plan',
    o.plan ?? 'MULTISITE',
    '--paid-until',
    o.paidUntil,
    '--customer',
    o.customer,
    ...(o.startsAt ? ['--starts-at', o.startsAt] : []),
    ...(o.limit !== undefined ? ['--limit', String(o.limit)] : []),
    ...(o.issuedAt ? ['--issued-at', o.issuedAt] : []),
    ...(o.licenseId ? ['--license-id', o.licenseId] : []),
  ];
  return execFileSync(process.execPath, args, { encoding: 'utf8' }).trim();
}

/** B30 · an ACAT1 catalog signed with the e2e "GafdaTec" key (what the Panel Acadexy publishes). */
export function signTestCatalog(payload: CatalogPayload): string {
  const checked = CatalogPayloadSchema.parse(payload);
  const sig = sign(null, Buffer.from(catalogSigningMessage(checked)), privateKey);
  return formatCatalog(checked, sig.toString('base64url'));
}

/** Catalog of version `v`: Básico with `basicLimit` and a monthly change from `basicFrom`. */
export function testCatalog(
  v: number,
  basicLimit: number,
  basicFrom = '2099-01-01',
): CatalogPayload {
  const p = (
    period: 'MONTHLY' | 'ANNUAL',
    amountCents: number,
    validFrom = '2026-11-01',
    validTo: string | null = null,
  ) => ({
    period,
    amountCents,
    validFrom,
    validTo,
  });
  return {
    v: 1,
    catalogVersion: v,
    issuedAt: '2026-11-28T15:00:00.000Z',
    currency: 'PEN',
    // B36: the panel publishes totals WITH IGV since PB13 (contract 1.5.0).
    pricesIncludeIgv: true,
    igvPercent: 18,
    plans: [
      {
        plan: 'BASIC',
        name: 'Básico',
        studentLimit: basicLimit,
        prices: [
          p('MONTHLY', 6_900, '2026-11-01', basicFrom),
          p('MONTHLY', 7_900, basicFrom),
          p('ANNUAL', 69_000),
        ],
      },
      {
        plan: 'STANDARD',
        name: 'Estándar',
        studentLimit: 250,
        prices: [p('MONTHLY', 11_900), p('ANNUAL', 119_000)],
      },
      {
        plan: 'MULTISITE',
        name: 'Ilimitado',
        studentLimit: null,
        prices: [p('MONTHLY', 17_900), p('ANNUAL', 179_000)],
      },
    ],
  };
}
