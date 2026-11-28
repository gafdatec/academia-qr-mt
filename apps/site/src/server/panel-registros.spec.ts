import { describe, expect, it, vi } from 'vitest';
import { handlePanelInbox, type PanelInboxEnv } from './panel-registros';

/** Pull token used only in this test, and its SHA-256 (what Pages keeps). */
const TOKEN = 'dGVzdC10b2tlbi1vZi10aGUtcGFuZWwtMzItYnl0ZXM';
const ID = (n: number) => `0b5e9a3c-1c9e-4f8a-9d3e-${String(n).padStart(12, '0')}`;

async function hashOf(text: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

function fakeKv(entries: Record<string, string>) {
  const store = new Map(Object.entries(entries));
  return {
    store,
    list: vi.fn(async ({ prefix, limit }: { prefix: string; limit: number }) => {
      const names = [...store.keys()].filter((k) => k.startsWith(prefix)).sort();
      return {
        keys: names.slice(0, limit).map((name) => ({ name })),
        list_complete: names.length <= limit,
      };
    }),
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    delete: vi.fn(async (key: string) => {
      store.delete(key);
    }),
  };
}

async function setup(entries: Record<string, string> = {}) {
  const kv = fakeKv(entries);
  const env: PanelInboxEnv = { SIGNUP_INBOX_KV: kv, PANEL_INBOX_TOKEN_SHA256: await hashOf(TOKEN) };
  return { kv, env };
}

function req(method: string, headers: Record<string, string> = {}, body?: string) {
  return new Request('https://acadexy.app/api/panel/registros', {
    method,
    headers: { Authorization: `Bearer ${TOKEN}`, ...headers },
    body,
  });
}

const ack = (ids: unknown, headers: Record<string, string> = {}) =>
  req('DELETE', { 'Content-Type': 'application/json', ...headers }, JSON.stringify({ ids }));

describe('GET/DELETE /api/panel/registros (B31)', () => {
  it('returns the sealed envelopes as stored, no-store, without CORS', async () => {
    const { env } = await setup({
      [`signup:${ID(1)}`]: '{"v":"acadexy.inbox/1","ct":"x"}',
      [`signup:${ID(2)}`]: '{"v":"acadexy.inbox/1","ct":"y"}',
      catalog: 'ACAT1.not-an-inbox-item',
    });
    const res = await handlePanelInbox(req('GET'), env);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(await res.json()).toEqual({
      ok: true,
      items: [
        { id: ID(1), envelope: '{"v":"acadexy.inbox/1","ct":"x"}' },
        { id: ID(2), envelope: '{"v":"acadexy.inbox/1","ct":"y"}' },
      ],
      more: false,
    });
  });

  it('caps one pull at 20 envelopes and says more are waiting', async () => {
    const entries = Object.fromEntries(
      Array.from({ length: 25 }, (_, i) => [`signup:${ID(i)}`, `{"n":${i}}`]),
    );
    const { env, kv } = await setup(entries);
    const body = (await (await handlePanelInbox(req('GET'), env)).json()) as {
      items: unknown[];
      more: boolean;
    };
    expect(body.items).toHaveLength(20);
    expect(body.more).toBe(true);
    expect(kv.get).toHaveBeenCalledTimes(20);
  });

  it('skips foreign keys and values that expired between list and get', async () => {
    const { env, kv } = await setup({ 'signup:not-a-uuid': 'x', [`signup:${ID(3)}`]: 'z' });
    kv.get.mockResolvedValueOnce(null);
    const body = (await (await handlePanelInbox(req('GET'), env)).json()) as { items: unknown[] };
    expect(body.items).toEqual([]);
    expect(kv.get).toHaveBeenCalledTimes(1);
  });

  it('acknowledges ids by deleting their keys (deduplicated)', async () => {
    const { env, kv } = await setup({ [`signup:${ID(1)}`]: 'a', [`signup:${ID(2)}`]: 'b' });
    const res = await handlePanelInbox(ack([ID(1), ID(1)]), env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, deleted: 1 });
    expect([...kv.store.keys()]).toEqual([`signup:${ID(2)}`]);
  });

  it.each([
    ['not a list', 'x'],
    ['empty', []],
    ['not uuids', ['catalog']],
    ['uppercase', [ID(1).toUpperCase()]],
    ['too many', Array.from({ length: 51 }, (_, i) => ID(i))],
  ])('DELETE with ids %s → 400 and nothing deleted', async (_, ids) => {
    const { env, kv } = await setup({ catalog: 'keep' });
    expect((await handlePanelInbox(ack(ids), env)).status).toBe(400);
    expect(kv.delete).not.toHaveBeenCalled();
  });

  it('DELETE needs JSON under 4 KB', async () => {
    const { env } = await setup();
    const text = req('DELETE', { 'Content-Type': 'text/plain' }, '{"ids":[]}');
    expect((await handlePanelInbox(text, env)).status).toBe(415);
    const big = req('DELETE', { 'Content-Type': 'application/json' }, 'x'.repeat(5000));
    expect((await handlePanelInbox(big, env)).status).toBe(413);
    const broken = req('DELETE', { 'Content-Type': 'application/json' }, '{nope');
    expect((await handlePanelInbox(broken, env)).status).toBe(400);
  });

  it.each([
    ['no header', {}],
    ['wrong token', { Authorization: `Bearer ${'A'.repeat(43)}` }],
    ['basic scheme', { Authorization: `Basic ${TOKEN}` }],
    ['token with spaces', { Authorization: `Bearer ${TOKEN} x` }],
  ])('%s → 401 and KV untouched', async (_, headers) => {
    const { env, kv } = await setup({ [`signup:${ID(1)}`]: 'a' });
    const r = new Request('https://acadexy.app/api/panel/registros', { headers });
    const res = await handlePanelInbox(r, env);
    expect(res.status).toBe(401);
    expect(res.headers.get('WWW-Authenticate')).toBe('Bearer');
    expect(kv.list).not.toHaveBeenCalled();
  });

  it('a browser request (any Origin) is refused even with the token', async () => {
    const { env, kv } = await setup();
    const res = await handlePanelInbox(req('GET', { Origin: 'https://acadexy.app' }), env);
    expect(res.status).toBe(403);
    expect(kv.list).not.toHaveBeenCalled();
  });

  it('only GET and DELETE; not configured → 404', async () => {
    const { env } = await setup();
    expect((await handlePanelInbox(req('POST'), env)).status).toBe(405);
    expect((await handlePanelInbox(req('PUT'), env)).headers.get('Allow')).toBe('GET, DELETE');
    expect((await handlePanelInbox(req('GET'), {})).status).toBe(404);
    const badHash = { ...env, PANEL_INBOX_TOKEN_SHA256: 'abc' };
    expect((await handlePanelInbox(req('GET'), badHash)).status).toBe(404);
    const noKv = { PANEL_INBOX_TOKEN_SHA256: env.PANEL_INBOX_TOKEN_SHA256 };
    expect((await handlePanelInbox(req('GET'), noKv)).status).toBe(404);
  });

  it('KV errors → 503; logs never carry ids, tokens or values', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { env, kv } = await setup({ [`signup:${ID(1)}`]: 'secret-envelope' });
    await handlePanelInbox(req('GET'), env);
    await handlePanelInbox(ack([ID(1)]), env);
    kv.list.mockRejectedValueOnce(new Error('down'));
    expect((await handlePanelInbox(req('GET'), env)).status).toBe(503);
    await handlePanelInbox(req('GET', { Authorization: 'Bearer nope' }), env);
    const lines = log.mock.calls.map((c) => c.join(' '));
    expect(lines).toEqual([
      'panel-registros: pull items=1 more=false',
      'panel-registros: ack deleted=1',
      'panel-registros: kv error',
      'panel-registros: unauthorized',
    ]);
  });
});
