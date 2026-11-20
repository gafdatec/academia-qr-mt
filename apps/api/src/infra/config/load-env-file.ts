import { existsSync } from 'node:fs';

/**
 * Local development convenience: loads `apps/api/.env` when present and NODE_ENV is not
 * production. Variables already set in the real environment win (Node does not override them).
 * In Railway there is no `.env` file: variables come from the service settings (B14).
 */
export function loadEnvFile(path = '.env'): boolean {
  if (process.env.NODE_ENV === 'production' || !existsSync(path)) return false;
  process.loadEnvFile(path);
  return true;
}
