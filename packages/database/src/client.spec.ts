import { describe, expect, it } from 'vitest';
import { createPrismaClient } from './client.js';

describe('createPrismaClient', () => {
  it('rejects an empty connection string', () => {
    expect(() => createPrismaClient('')).toThrow('connectionString is required');
  });

  it('rejects an invalid pool size', () => {
    expect(() =>
      createPrismaClient('postgresql://u:p@localhost:5999/none', { poolMax: 0 }),
    ).toThrow('poolMax must be a positive integer');
  });

  it('builds a client without connecting', async () => {
    const client = createPrismaClient('postgresql://user:pass@localhost:5999/none', { poolMax: 2 });
    expect(typeof client.$connect).toBe('function');
    await client.$disconnect();
  });
});
