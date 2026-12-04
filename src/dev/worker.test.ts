import worker, { type Env } from '../../worker/src/index';

function kv() {
  const m = new Map<string, string>();
  return { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => { m.set(k, v); } } as unknown as KVNamespace;
}
const env = (): Env => ({ GEMINI_API_KEY: 'k', ALLOWED_ORIGINS: 'https://site.test', DAILY_LIMIT: '2', QUOTA: kv() });
const req = (body: unknown, origin = 'https://site.test') =>
  new Request('https://w.test', { method: 'POST', headers: { origin, 'content-type': 'application/json', 'cf-connecting-ip': '1.2.3.4' }, body: JSON.stringify(body) });
const ok = { system: 's', turns: [{ role: 'user', text: 'hi' }] };

describe('free AI proxy worker', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toContain('generativelanguage.googleapis.com');
      expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('k');
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"rungs":[]}' }] } }] }), { status: 200 });
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('answers the allowed origin and keeps the key server-side', async () => {
    const r = await worker.fetch(req(ok), env());
    expect(r.status).toBe(200);
    expect(r.headers.get('access-control-allow-origin')).toBe('https://site.test');
    expect(await r.json()).toMatchObject({ text: '{"rungs":[]}', remaining: 1 });
  });

  it('rejects other origins', async () => {
    expect((await worker.fetch(req(ok, 'https://evil.test'), env())).status).toBe(403);
  });

  it('enforces the daily limit but does not count repair turns', async () => {
    const e = env();
    expect((await worker.fetch(req(ok), e)).status).toBe(200);
    expect((await worker.fetch(req(ok), e)).status).toBe(200);
    const repair = { system: 's', turns: [{ role: 'user', text: 'a' }, { role: 'assistant', text: 'b' }, { role: 'user', text: 'fix' }] };
    expect((await worker.fetch(req(repair), e)).status).toBe(200);
    expect((await worker.fetch(req(ok), e)).status).toBe(429);
  });

  it('validates the request shape', async () => {
    expect((await worker.fetch(req({ system: 1, turns: [] }), env())).status).toBe(400);
  });
});
