#!/usr/bin/env node
// B17 · issues a license signed by GafdaTec (decision 36). Prints ONLY the token on stdout.
//   node scripts/license/issue-license.mjs --key /ruta/gafdatec-license.pem \
//     --instance academia-x --academy "Academia X" --plan BASIC --paid-until 2026-12-31 \
//     --customer RUC:20612538086 [--period MONTHLY|ANNUAL] [--starts-at YYYY-MM-DD]
//     [--limit N|none] [--grace 7] [--license-id <uuid>] [--issued-at <ISO datetime>]
// --customer = document of who pays (DNI:12345678, CE:001234567 or RUC:20…): it must equal the
// document of the academy legal profile, or the activation fails (LICENSE_CUSTOMER_MISMATCH).
// Renewing = issuing a new license (new --license-id, later issuedAt).
import { createPrivateKey, randomUUID, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  assertOutsideRepo,
  fail,
  INSTANCE_ID_RE,
  isIsoDate,
  LICENSE_PREFIX,
  limaToday,
  PERIODS,
  PLANS,
  parseArgs,
} from './lib.mjs';

const a = parseArgs(process.argv.slice(2), [
  'key',
  'instance',
  'academy',
  'plan',
  'paid-until',
  'customer',
  'period',
  'starts-at',
  'limit',
  'grace',
  'license-id',
  'issued-at',
]);

for (const required of ['key', 'instance', 'academy', 'plan', 'paid-until', 'customer']) {
  if (!a[required]) fail(`--${required} is required`);
}
if (!INSTANCE_ID_RE.test(a.instance)) fail('--instance must look like "academia-x"');
const academyName = a.academy.trim();
if (academyName.length < 2 || academyName.length > 160)
  fail('--academy must have 2 to 160 characters');
if (!(a.plan in PLANS)) fail(`--plan must be one of ${Object.keys(PLANS).join(', ')}`);
const period = a.period ?? 'MONTHLY';
if (!PERIODS.includes(period)) fail(`--period must be one of ${PERIODS.join(', ')}`);
const startsAt = a['starts-at'] ?? limaToday();
const paidUntil = a['paid-until'];
if (!isIsoDate(startsAt) || !isIsoDate(paidUntil)) fail('dates must be YYYY-MM-DD');
if (paidUntil < startsAt) fail('--paid-until must be on or after --starts-at');

let studentLimit = PLANS[a.plan];
if (a.limit !== undefined) {
  if (a.limit === 'none') studentLimit = null;
  else if (/^[1-9]\d{0,6}$/.test(a.limit)) studentLimit = Number(a.limit);
  else fail('--limit must be a positive number or "none"');
}
const graceDays = a.grace === undefined ? 7 : Number(a.grace);
if (!Number.isInteger(graceDays) || graceDays < 0 || graceDays > 30)
  fail('--grace must be 0 to 30');

const customer = /^(DNI|CE|RUC):([0-9A-Z]{8,12})$/.exec(a.customer.toUpperCase());
if (!customer) fail('--customer must look like RUC:20612538086, DNI:12345678 or CE:001234567');

const licenseId = a['license-id'] ?? randomUUID();
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(licenseId)) {
  fail('--license-id must be a UUID');
}
const issuedAt = a['issued-at'] ?? new Date().toISOString();
if (Number.isNaN(Date.parse(issuedAt)) || !/Z$|[+-]\d{2}:\d{2}$/.test(issuedAt)) {
  fail('--issued-at must be an ISO date-time with offset');
}

assertOutsideRepo(a.key);
const key = createPrivateKey(readFileSync(a.key));
if (key.asymmetricKeyType !== 'ed25519') fail('--key is not an Ed25519 private key');

// Key order = LicensePayloadSchema of packages/shared/src/license.ts.
const payload = {
  v: 1,
  licenseId: licenseId.toLowerCase(),
  instanceId: a.instance,
  academyName,
  plan: a.plan,
  studentLimit,
  period,
  startsAt,
  paidUntil,
  graceDays,
  issuedAt,
  customerDocument: { type: customer[1], number: customer[2] },
};
const message = `${LICENSE_PREFIX}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;
const signature = sign(null, Buffer.from(message), key).toString('base64url');
process.stdout.write(`${message}.${signature}\n`);
