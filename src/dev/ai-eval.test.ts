// Real evaluation against a live model. Runs only when AI_EVAL_PROVIDER is set:
//   AI_EVAL_PROVIDER=gemini GEMINI_API_KEY=... npm run eval:ai
//   AI_EVAL_PROVIDER=claude ANTHROPIC_API_KEY=... npm run eval:ai
// Options: AI_EVAL_SET=curated (default) | synthetic | all, AI_EVAL_LIMIT=<n programs>, AI_EVAL_LANGS=id,en
import { mkdirSync, writeFileSync } from 'node:fs';
import { callerFor, type ProviderId } from '../ai/generate';
import { reportMarkdown, runEval } from '../ai/eval';
import { EVAL_SET } from '../ai/dataset';
import type { Lang } from '../i18n';

const provider = process.env.AI_EVAL_PROVIDER as ProviderId | undefined;
(provider ? it : it.skip)('evaluate the AI on held-out programs', async () => {
  const call = callerFor({ provider: provider!, geminiKey: process.env.GEMINI_API_KEY, claudeKey: process.env.ANTHROPIC_API_KEY, geminiModel: process.env.AI_EVAL_MODEL, claudeModel: process.env.AI_EVAL_MODEL });
  const which = process.env.AI_EVAL_SET ?? 'curated';
  let entries = EVAL_SET.filter((e) => which === 'all' || (which === 'synthetic') === (e.source === 'synthetic'));
  if (process.env.AI_EVAL_LIMIT) entries = entries.slice(0, Number(process.env.AI_EVAL_LIMIT));
  const langs = (process.env.AI_EVAL_LANGS?.split(',') ?? ['id', 'en']) as Lang[];
  const r = await runEval(call, { entries, langs });
  const out = process.env.EVAL_OUT ?? 'eval-results';
  mkdirSync(out, { recursive: true });
  const label = `${provider}${process.env.AI_EVAL_MODEL ? ' ' + process.env.AI_EVAL_MODEL : ''} ${new Date().toISOString().slice(0, 16)}`;
  writeFileSync(`${out}/report.md`, reportMarkdown(r, label));
  writeFileSync(`${out}/report.json`, JSON.stringify(r, null, 2));
  console.log(reportMarkdown(r, label).split('\n').slice(0, 3).join('\n'));
}, 30 * 60_000);
