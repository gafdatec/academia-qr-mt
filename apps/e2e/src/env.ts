import { fileURLToPath } from 'node:url';

/**
 * Settings of the e2e run. The app under test is the production build of the web (`next start`)
 * in front of the real API, with the demo seed of `@alq/database` (fictitious data, B2).
 */
export const BASE_URL = process.env.E2E_BASE_URL ?? 'http://localhost:3000';

/** Work files of the run (sessions, fake camera video, ids): never committed. */
export const STATE_DIR = fileURLToPath(new URL('../.e2e/', import.meta.url));
export const statePath = (name: string) => `${STATE_DIR}${name}`;
export const QR_VIDEO = statePath('qr.y4m');
export const FIXTURE_FILE = statePath('fixture.json');

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`e2e: ${name} is not set (same value as the seed)`);
  return value;
}

/** Demo accounts of the seed (`packages/database/prisma/seed`). */
export const USERS = {
  siteAdmin: { username: 'admin.sanborja@example.com', passwordEnv: 'SEED_DEMO_PASSWORD' },
  generalAdmin: { username: 'general@example.com', passwordEnv: 'SEED_DEMO_PASSWORD' },
  guardian: { username: 'rosa.quispe@example.com', passwordEnv: 'SEED_DEMO_PASSWORD' },
  student: { username: '70000001', passwordEnv: 'SEED_DEMO_PASSWORD' },
  systemAdmin: { username: process.env.SEED_ADMIN_EMAIL ?? '', passwordEnv: 'SEED_ADMIN_PASSWORD' },
} as const;
export type UserKey = keyof typeof USERS;

export function credentials(user: UserKey): { username: string; password: string } {
  const { username, passwordEnv } = USERS[user];
  if (!username) throw new Error('e2e: SEED_ADMIN_EMAIL is not set');
  return { username, password: required(passwordEnv) };
}

/** Signed-in browser state of a role (cookies), written by the global setup. */
export const sessionFile = (user: UserKey) => statePath(`session-${user}.json`);

/** Ids and names created by the global setup for the tests. */
export interface E2eFixture {
  siteId: string;
  /** Overdue student (demo seed) scanned by the scanner test, enrolled in a class open now. */
  scanStudent: { id: string; fullName: string };
  scanGroupName: string;
  /** F21: the signed QR text of `scanStudent` (what a USB / Bluetooth reader types). */
  scanQr: string;
  /** Student that pays in the billing test (pending charges in the demo seed). */
  payStudent: { id: string; fullName: string };
}
