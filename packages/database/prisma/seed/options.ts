// B2 · Seed options from env + validation + password hashing.
import { hash } from '@node-rs/argon2';

/** OWASP 2025 argon2id baseline (m=19 MiB, t=2, p=1). B3 must hash with the same parameters. */
export const ARGON2_OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export interface SeedOptions {
  adminEmail: string;
  adminPassword: string;
  adminFirstName: string;
  adminLastName: string;
  demo: boolean;
  demoPassword?: string;
  production: boolean;
  /** Clock override for deterministic tests. */
  now?: Date;
}

export interface SeedSummary {
  adminCreated: boolean;
  demoCreated: boolean;
  today: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 12;

export function seedOptionsFromEnv(env: NodeJS.ProcessEnv = process.env): SeedOptions {
  const production = env.NODE_ENV === 'production';
  const demoRaw = env.SEED_DEMO?.trim().toLowerCase();
  const demo = demoRaw === undefined || demoRaw === '' ? !production : demoRaw === 'true';
  return {
    adminEmail: env.SEED_ADMIN_EMAIL ?? '',
    adminPassword: env.SEED_ADMIN_PASSWORD ?? '',
    adminFirstName: env.SEED_ADMIN_FIRST_NAME || 'Administrador',
    adminLastName: env.SEED_ADMIN_LAST_NAME || 'del Sistema',
    demo,
    demoPassword: env.SEED_DEMO_PASSWORD,
    production,
  };
}

export function assertSeedOptions(o: SeedOptions): void {
  if (o.production && o.demo) {
    throw new Error(
      'seed: demo data is not allowed when NODE_ENV=production (set SEED_DEMO=false)',
    );
  }
  if (!EMAIL_RE.test(o.adminEmail.trim())) {
    throw new Error('seed: SEED_ADMIN_EMAIL is missing or invalid');
  }
  if (o.adminPassword.length < MIN_PASSWORD) {
    throw new Error(`seed: SEED_ADMIN_PASSWORD must have at least ${MIN_PASSWORD} characters`);
  }
  if (o.demo && (o.demoPassword ?? '').length < MIN_PASSWORD) {
    throw new Error(`seed: SEED_DEMO_PASSWORD must have at least ${MIN_PASSWORD} characters`);
  }
}

export function hashPassword(plain: string): Promise<string> {
  return hash(plain, ARGON2_OPTIONS);
}
