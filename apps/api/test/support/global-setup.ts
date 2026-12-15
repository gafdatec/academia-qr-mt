// B39 · once per e2e run: alq_app (LOGIN, no BYPASSRLS) ready on the e2e database.
import { loadEnvFile } from '../../src/infra/config/load-env-file.js';
import { prepareAppRole } from './app-role.js';

export default async function setup(): Promise<void> {
  loadEnvFile();
  await prepareAppRole();
}
