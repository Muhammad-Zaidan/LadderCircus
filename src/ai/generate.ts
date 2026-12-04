import type { Lang } from '../i18n';
import type { Project } from '../core/types';
import { repairPrompt, systemPrompt, userPrompt } from './prompt';
import { extractJson, projectToSpec, specToProject } from './spec';

export type ProviderId = 'free' | 'gemini' | 'claude';

export interface AiSettings {
  provider: ProviderId;
  geminiKey?: string;
  claudeKey?: string;
  geminiModel?: string;
  claudeModel?: string;
}

export interface ChatTurn { role: 'user' | 'assistant'; text: string }

/** Endpoint of the free proxy (Cloudflare Worker); empty when the site is built without one. */
export const FREE_ENDPOINT: string = (import.meta.env?.VITE_AI_ENDPOINT as string | undefined) ?? '';

export class AiError extends Error {
  constructor(message: string, public code: 'no-key' | 'quota' | 'network' | 'refused' | 'invalid' | 'provider') { super(message); }
}

type Caller = (system: string, turns: ChatTurn[], signal?: AbortSignal) => Promise<string>;

async function callFree(system: string, turns: ChatTurn[], signal?: AbortSignal): Promise<string> {
  if (!FREE_ENDPOINT) throw new AiError('Free AI is not configured on this site.', 'no-key');
  let res: Response;
  try {
    res = await fetch(FREE_ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ system, turns }), signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new AiError('Could not reach the AI service.', 'network');
  }
  const body = await res.json().catch(() => ({})) as { text?: string; error?: string };
  if (res.status === 429) throw new AiError(body.error ?? 'Daily free quota used up.', 'quota');
  if (!res.ok || typeof body.text !== 'string') throw new AiError(body.error ?? `AI service error (${res.status}).`, 'provider');
  return body.text;
}

/** Google Gemini REST (generateContent) with the user's own key. */
async function callGemini(key: string, model: string, system: string, turns: ChatTurn[], signal?: AbortSignal): Promise<string> {
  let res: Response;
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: turns.map((t) => ({ role: t.role === 'assistant' ? 'model' : 'user', parts: [{ text: t.text }] })),
        generationConfig: { responseMimeType: 'application/json', temperature: 0.2, maxOutputTokens: 16000 },
      }),
      signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new AiError('Could not reach Google Gemini.', 'network');
  }
  const body = await res.json().catch(() => ({})) as { candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[]; error?: { message?: string } };
  if (res.status === 429) throw new AiError(body.error?.message ?? 'Gemini quota exceeded.', 'quota');
  if (res.status === 400 || res.status === 401 || res.status === 403) throw new AiError(body.error?.message ?? 'Gemini rejected the key or request.', 'no-key');
  if (!res.ok) throw new AiError(body.error?.message ?? `Gemini error ${res.status}.`, 'provider');
  const cand = body.candidates?.[0];
  if (cand?.finishReason === 'SAFETY') throw new AiError('Gemini declined this request.', 'refused');
  const text = cand?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  if (!text) throw new AiError('Gemini returned an empty answer.', 'provider');
  return text;
}

/** Claude with the user's own key (official SDK, browser mode). */
async function callClaude(key: string, model: string, system: string, turns: ChatTurn[], signal?: AbortSignal): Promise<string> {
  const { default: Anthropic } = await import('@anthropic-ai/sdk'); // loaded only when Claude is used
  const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
  try {
    const stream = client.beta.messages.stream({
      model,
      max_tokens: 32000,
      system,
      output_config: { effort: 'medium' },
      // On a policy decline the API retries on a fallback model inside the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages: turns.map((t) => ({ role: t.role, content: t.text })),
    }, { signal });
    const msg = await stream.finalMessage();
    if (msg.stop_reason === 'refusal') throw new AiError('Claude declined this request.', 'refused');
    return msg.content.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('');
  } catch (e) {
    if (e instanceof AiError || (e as Error).name === 'AbortError') throw e;
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new AiError('Claude rejected the API key.', 'no-key');
    if (e instanceof Anthropic.RateLimitError) throw new AiError('Claude rate limit reached; try again shortly.', 'quota');
    if (e instanceof Anthropic.APIConnectionError) throw new AiError('Could not reach Claude.', 'network');
    if (e instanceof Anthropic.APIError) throw new AiError(`Claude error ${e.status ?? ''}: ${e.message}`, 'provider');
    throw e;
  }
}

export function callerFor(s: AiSettings): Caller {
  if (s.provider === 'gemini') {
    if (!s.geminiKey) throw new AiError('Enter your Gemini API key in AI settings.', 'no-key');
    return (sys, t, sig) => callGemini(s.geminiKey!, s.geminiModel || 'gemini-2.5-flash', sys, t, sig);
  }
  if (s.provider === 'claude') {
    if (!s.claudeKey) throw new AiError('Enter your Claude API key in AI settings.', 'no-key');
    return (sys, t, sig) => callClaude(s.claudeKey!, s.claudeModel || 'claude-opus-5-5', sys, t, sig);
  }
  return callFree;
}

export interface GenerateResult { project: Project; warnings: string[]; attempts: number }

/**
 * Ask for a program, validate it, and on validation errors send them back once for repair.
 * `current` switches to "modify this program" mode.
 */
export async function generateProgram(request: string, lang: Lang, call: Caller, current?: Project, signal?: AbortSignal, onStatus?: (s: 'thinking' | 'repairing') => void): Promise<GenerateResult> {
  const system = systemPrompt(lang, request);
  const turns: ChatTurn[] = [{ role: 'user', text: userPrompt(request, current ? JSON.stringify(projectToSpec(current)) : undefined) }];
  let lastErrors: string[] = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    onStatus?.(attempt === 1 ? 'thinking' : 'repairing');
    const text = await call(system, turns, signal);
    let parsed: unknown;
    try { parsed = extractJson(text); } catch (e) { lastErrors = [`Reply was not valid JSON: ${(e as Error).message}`]; }
    if (parsed !== undefined) {
      const r = specToProject(parsed);
      if (r.project) return { project: { ...r.project, templateId: undefined }, warnings: r.warnings, attempts: attempt };
      lastErrors = r.errors;
    }
    turns.push({ role: 'assistant', text }, { role: 'user', text: repairPrompt(lastErrors) });
  }
  throw new AiError(lastErrors.slice(0, 5).join(' '), 'invalid');
}
