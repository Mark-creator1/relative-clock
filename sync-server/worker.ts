interface Statement {
  bind(...values: unknown[]): Statement;
  first<T>(): Promise<T | null>;
  run(): Promise<{ meta: { changes?: number } }>;
}
export interface Env { DB: { prepare(query: string): Statement }; AUTH_HASH: string; ALLOWED_ORIGINS: string }
interface Row { revision: number; envelope: string }
const MAX_BYTES = 512_000;
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin') || '';
    const allowed = env.ALLOWED_ORIGINS.split(',').includes(origin);
    const headers: Record<string, string> = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Vary': 'Origin', ...(allowed ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '3600' } : {}) };
    const respond = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers });
    if (origin && !allowed) return respond(403, { error: 'origin' });
    if (new URL(request.url).pathname !== '/sync') return respond(404, { error: 'not_found' });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    const token = request.headers.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
    if (!token || !/^[a-f0-9]{64}$/.test(env.AUTH_HASH)) return respond(401, { error: 'unauthorized' });
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))].map(b => b.toString(16).padStart(2, '0')).join('');
    let difference = 0; for (let i = 0; i < 64; i++) difference |= hash.charCodeAt(i) ^ env.AUTH_HASH.charCodeAt(i);
    if (difference) return respond(401, { error: 'unauthorized' });
    try {
      if (request.method === 'GET') {
        const row = await env.DB.prepare('SELECT revision, envelope FROM shared_state WHERE id = 1').first<Row>();
        return respond(200, row ? { revision: row.revision, envelope: JSON.parse(row.envelope) } : { revision: 0, envelope: null });
      }
      if (request.method !== 'PUT') return respond(405, { error: 'method' });
      if (Number(request.headers.get('Content-Length')) > MAX_BYTES) return respond(413, { error: 'too_large' });
      // Bound streamed input as well as Content-Length (which callers can omit).
      const reader = request.body?.getReader(); if (!reader) return respond(400, { error: 'body' });
      const chunks: Uint8Array[] = []; let size = 0;
      for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > MAX_BYTES) { await reader.cancel(); return respond(413, { error: 'too_large' }); } chunks.push(value); }
      const bytes = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      let body; try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { return respond(400, { error: 'json' }); }
      const { revision, envelope } = body || {};
      if (!Number.isSafeInteger(revision) || revision < 0 || revision >= Number.MAX_SAFE_INTEGER || envelope?.version !== 1 || !/^[A-Za-z0-9_-]{16}$/.test(envelope.iv) || typeof envelope.ciphertext !== 'string' || !/^[A-Za-z0-9_-]{22,500000}$/.test(envelope.ciphertext)) return respond(400, { error: 'format' });
      const serialized = JSON.stringify({ version: 1, iv: envelope.iv, ciphertext: envelope.ciphertext });
      const result = revision === 0
        ? await env.DB.prepare('INSERT INTO shared_state (id, revision, envelope, updated_at) VALUES (1, 1, ?, ?) ON CONFLICT(id) DO NOTHING').bind(serialized, Date.now()).run()
        : await env.DB.prepare('UPDATE shared_state SET revision = revision + 1, envelope = ?, updated_at = ? WHERE id = 1 AND revision = ?').bind(serialized, Date.now(), revision).run();
      return result.meta.changes === 1 ? respond(200, { revision: revision + 1 }) : respond(409, { error: 'conflict' });
    } catch { return respond(503, { error: 'temporarily_unavailable' }); }
  },
};
