/**
 * LadderCircus free AI proxy (Cloudflare Workers free plan).
 * Keeps the Gemini key on the server, limits each visitor to DAILY_LIMIT generations per day (KV),
 * and only answers the site's own origin.
 */
export interface Env {
  GEMINI_API_KEY: string;           // secret: wrangler secret put GEMINI_API_KEY
  ALLOWED_ORIGINS: string;          // comma-separated, e.g. "https://laddercircus.pages.dev,http://localhost:5173"
  DAILY_LIMIT?: string;             // default 20
  GEMINI_MODEL?: string;            // default gemini-2.5-flash
  QUOTA: KVNamespace;
}

interface Turn { role: 'user' | 'assistant'; text: string }

const MAX_BODY = 200_000;

function cors(origin: string | null, env: Env): Record<string, string> {
  const allowed = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
  const ok = origin && allowed.includes(origin);
  return ok ? { 'access-control-allow-origin': origin!, 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', vary: 'origin' } : {};
}

const json = (body: unknown, status: number, headers: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

async function visitorKey(req: Request): Promise<string> {
  const ip = req.headers.get('cf-connecting-ip') ?? 'unknown';
  const day = new Date().toISOString().slice(0, 10);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${day}:${ip}`));
  return `q:${day}:${[...new Uint8Array(digest)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const h = cors(req.headers.get('origin'), env);
    if (req.method === 'OPTIONS') return new Response(null, { status: h['access-control-allow-origin'] ? 204 : 403, headers: h });
    if (req.method !== 'POST') return json({ error: 'POST only' }, 405, h);
    if (!h['access-control-allow-origin']) return json({ error: 'Origin not allowed' }, 403, h);

    const raw = await req.text();
    if (raw.length > MAX_BODY) return json({ error: 'Request too large' }, 413, h);
    let body: { system?: unknown; turns?: unknown };
    try { body = JSON.parse(raw); } catch { return json({ error: 'Invalid JSON' }, 400, h); }
    const turns = body.turns as Turn[];
    if (typeof body.system !== 'string' || !Array.isArray(turns) || turns.length === 0 || turns.length > 6
      || !turns.every((t) => (t?.role === 'user' || t?.role === 'assistant') && typeof t.text === 'string')) {
      return json({ error: 'Bad request shape' }, 400, h);
    }

    // Count only first attempts; the automatic repair turn (3+ turns) is free.
    const limit = Number(env.DAILY_LIMIT ?? 20);
    const key = await visitorKey(req);
    const used = Number((await env.QUOTA.get(key)) ?? 0);
    if (turns.length === 1) {
      if (used >= limit) return json({ error: `Daily free limit (${limit}) reached. Use your own API key in AI settings, or try again tomorrow.` }, 429, h);
      await env.QUOTA.put(key, String(used + 1), { expirationTtl: 60 * 60 * 26 });
    }

    const model = env.GEMINI_MODEL ?? 'gemini-2.5-flash';
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: body.system }] },
        contents: turns.map((t) => ({ role: t.role === 'assistant' ? 'model' : 'user', parts: [{ text: t.text }] })),
        generationConfig: { responseMimeType: 'application/json', temperature: 0.2, maxOutputTokens: 16000 },
      }),
    });
    const out = await res.json().catch(() => ({})) as { candidates?: { content?: { parts?: { text?: string }[] } }[]; error?: { message?: string } };
    if (res.status === 429) return json({ error: 'The free AI is busy right now. Try again in a minute.' }, 429, h);
    if (!res.ok) return json({ error: `Upstream error ${res.status}` }, 502, h);
    const text = out.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    if (!text) return json({ error: 'Empty answer from the model' }, 502, h);
    return json({ text, remaining: Math.max(0, limit - used - (turns.length === 1 ? 1 : 0)) }, 200, h);
  },
};
