import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  addDaysIso,
  RESERVED_SUBDOMAINS,
  TRIAL_DAYS,
  UNPAID_TRIAL_DELETE_DAYS,
  unpaidTrialDeletionDate,
  unpaidTrialPowerOffDate,
} from '@alq/shared';
import { describe, expect, it } from 'vitest';

/**
 * B29 · scripts/deploy/trial-power-lib.mjs is self-contained (runs on GafdaTec's PC without a
 * workspace build), so its copy of the trial dates must match "Mi plan" (@alq/shared).
 */
const ROOT = resolve(import.meta.dirname, '../../../../..');
const load = async <T>(file: string): Promise<T> =>
  (await import(pathToFileURL(resolve(ROOT, 'scripts/deploy', file)).href)) as T;

interface PowerLib {
  TRIAL_DAYS: number;
  UNPAID_TRIAL_DELETE_DAYS: number;
  KEPT_SERVICES: string[];
  trialTimeline(start: string): { accessUntil: string; powerOffOn: string; deleteOn: string };
}

describe('B29 trial-power script', () => {
  it('uses the trial dates of @alq/shared', async () => {
    const lib = await load<PowerLib>('trial-power-lib.mjs');
    expect([lib.TRIAL_DAYS, lib.UNPAID_TRIAL_DELETE_DAYS]).toEqual([
      TRIAL_DAYS,
      UNPAID_TRIAL_DELETE_DAYS,
    ]);
    for (const start of ['2026-11-01', '2026-12-28', '2027-02-25']) {
      const accessUntil = addDaysIso(start, TRIAL_DAYS);
      expect(lib.trialTimeline(start)).toEqual({
        accessUntil,
        powerOffOn: unpaidTrialPowerOffDate(accessUntil),
        deleteOn: unpaidTrialDeletionDate(accessUntil),
      });
    }
  });

  it('never powers off Postgres', async () => {
    const lib = await load<PowerLib>('trial-power-lib.mjs');
    expect(lib.KEPT_SERVICES).toEqual(['Postgres']);
  });

  it('B28 signup and B26 install check share the reserved subdomains', async () => {
    const { RESERVED_IDS } = await load<{ RESERVED_IDS: string[] }>('check-lib.mjs');
    expect([...RESERVED_SUBDOMAINS].sort()).toEqual([...RESERVED_IDS].sort());
  });
});
