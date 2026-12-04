import { describe, expect, it } from 'vitest';
import {
  assertDemoTargets,
  demoDatabaseUrl,
  maintenanceUrl,
  parseDbUrl,
  quoteTable,
} from './guards.js';

const DEV = 'postgresql://academia:pw@localhost:5433/academia_qr';
const dev = parseDbUrl(DEV, 'DIRECT_URL');
const demo = parseDbUrl(demoDatabaseUrl(DEV), 'DEMO_DATABASE_URL');

describe('B34 demo guards', () => {
  it('derives <dev database>_demo on the same server', () => {
    expect(demo).toMatchObject({ host: 'localhost', port: '5433', database: 'academia_qr_demo' });
    expect(maintenanceUrl(demo.url)).toBe('postgresql://academia:pw@localhost:5433/postgres');
  });

  it('accepts a local dev -> local _demo pair', () => {
    expect(() => assertDemoTargets(dev, demo, {})).not.toThrow();
  });

  it('refuses production, remote hosts and wrong names', () => {
    expect(() => assertDemoTargets(dev, demo, { NODE_ENV: 'production' })).toThrow(/production/);
    const remote = parseDbUrl('postgresql://u:p@db.railway.internal:5432/app_demo', 'x');
    expect(() => assertDemoTargets(dev, remote, {})).toThrow(/not local/);
    const remoteSource = parseDbUrl('postgresql://u:p@db.example.com:5432/app', 'x');
    expect(() => assertDemoTargets(remoteSource, demo, {})).toThrow(/not local/);
    expect(() => assertDemoTargets(dev, dev, {})).toThrow(/_demo/);
    const test = parseDbUrl('postgresql://u:p@localhost:5433/academia_qr_test', 'x');
    expect(() => assertDemoTargets(test, demo, {})).toThrow(/development database/);
    expect(() => assertDemoTargets(demo, demo, {})).toThrow(/development database/);
  });

  it('reads only the known development database (audit H-01)', () => {
    const copy = parseDbUrl('postgresql://u:p@localhost:5433/prod_copy', 'x');
    expect(() => assertDemoTargets(copy, demo, {})).toThrow(
      /not the development database "academia_qr"/,
    );
    expect(() =>
      assertDemoTargets(copy, demo, { DEMO_SOURCE_DATABASE: 'prod_copy' }),
    ).not.toThrow();
    expect(() => assertDemoTargets(dev, demo, { DEMO_SOURCE_DATABASE: 'otra' })).toThrow(/"otra"/);
  });

  it('rejects odd URLs and table names', () => {
    expect(() => parseDbUrl('mysql://u:p@localhost/x', 'x')).toThrow(/postgresql/);
    expect(() => parseDbUrl('not a url', 'x')).toThrow(/valid/);
    expect(() => parseDbUrl('postgresql://u:p@localhost/Bad-Name', 'x')).toThrow(/lowercase/);
    expect(quoteTable('audit_logs')).toBe('"public"."audit_logs"');
    expect(() => quoteTable('x"; DROP TABLE users; --')).toThrow(/unexpected/);
  });

  it('DEMO_DATABASE_URL wins over the derived name', () => {
    const url = 'postgresql://u:p@127.0.0.1:5433/otra_demo';
    expect(demoDatabaseUrl(DEV, url)).toBe(url);
    expect(demoDatabaseUrl(DEV, '  ')).toBe(demo.url);
  });
});
