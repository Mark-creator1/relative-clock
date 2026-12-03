import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import worker, { type Env } from '../sync-server/worker';
const token = 'a'.repeat(43), origin = 'https://mark-creator1.github.io';
const envelope = { version: 1, iv: 'a'.repeat(16), ciphertext: 'b'.repeat(30) };
async function service() {
  const db = new DatabaseSync(':memory:'); db.exec(readFileSync(new URL('../sync-server/migrations/0001_shared_state.sql', import.meta.url), 'utf8'));
  const env: Env = {
    AUTH_HASH: Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex'), ALLOWED_ORIGINS: origin,
    DB: { prepare(sql) { let bindings: any[] = []; return { bind(...values) { bindings = values; return this; }, async first<T>() { return (db.prepare(sql).get(...bindings) as T) || null; }, async run() { return { meta: { changes: Number(db.prepare(sql).run(...bindings).changes) } }; } }; } },
  };
  const request = (method = 'GET', body?: unknown, auth = token, requestOrigin = origin) => worker.fetch(new Request('https://sync.example/sync', { method, headers: { Authorization: `Bearer ${auth}`, Origin: requestOrigin, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }), env);
  return { request, db };
}
describe('private D1 sync service', () => {
  it('authenticates reads and writes, restricts browser origins and caches nothing', async () => {
    const s = await service();
    expect((await s.request('GET', undefined, '')).status).toBe(401);
    expect((await s.request('GET', undefined, token, 'https://evil.example')).status).toBe(403);
    const response = await s.request(); expect(response.headers.get('Cache-Control')).toBe('no-store'); expect(response.headers.get('Access-Control-Allow-Origin')).toBe(origin);
    expect(await response.json()).toEqual({ revision: 0, envelope: null }); expect((await s.request('OPTIONS')).status).toBe(204); s.db.close();
  });
  it('atomically initializes and compare-and-swaps real SQLite data', async () => {
    const s = await service();
    expect((await s.request('PUT', { revision: 0, envelope })).status).toBe(200);
    expect((await s.request('PUT', { revision: 0, envelope })).status).toBe(409);
    expect((await s.request('PUT', { revision: 1, envelope })).status).toBe(200);
    expect((await s.request('PUT', { revision: 1, envelope })).status).toBe(409);
    expect(await (await s.request()).json()).toEqual({ revision: 2, envelope }); s.db.close();
  });
  it('rejects malformed, oversized and unsupported requests', async () => {
    const s = await service(); expect((await s.request('PUT', { revision: -1, envelope })).status).toBe(400);
    expect((await s.request('PUT', { revision: 0, envelope: { ...envelope, iv: 'bad' } })).status).toBe(400);
    expect((await s.request('PUT', { revision: 0, envelope: { ...envelope, ciphertext: 'x'.repeat(520000) } })).status).toBe(413);
    expect((await s.request('POST')).status).toBe(405); s.db.close();
  });
});
