import type { Lang } from '../i18n';
import { EVAL_SET, type DatasetEntry } from './dataset';
import { runChecks, type CheckFailure } from './dataset/types';
import { generateProgram, type ChatTurn } from './generate';

export type Caller = (system: string, turns: ChatTurn[]) => Promise<string>;

export interface EvalCase { entry: string; lang: Lang; prompt: string; valid: boolean; passed: boolean; attempts: number; failures: CheckFailure[]; error?: string; ms: number }
export interface EvalReport { cases: EvalCase[]; validRate: number; passRate: number }

/** The request a grader sends: the user's words plus the tag names the behaviour checks look for. */
export function evalPrompt(e: DatasetEntry, prompt: string, lang: Lang): string {
  if (!e.ioHint) return prompt;
  return lang === 'id' ? `${prompt}. Gunakan nama tag persis: ${e.ioHint}.` : `${prompt}. Use exactly these tag names: ${e.ioHint}.`;
}

/** Ask the model for every held-out request and grade the result by simulating the behaviour checks. */
export async function runEval(call: Caller, opts: { langs?: Lang[]; entries?: DatasetEntry[] } = {}): Promise<EvalReport> {
  const cases: EvalCase[] = [];
  for (const e of opts.entries ?? EVAL_SET) for (const lang of opts.langs ?? (['id', 'en'] as Lang[])) {
    for (const p of e.prompts[lang]) {
      const prompt = evalPrompt(e, p, lang);
      const t0 = Date.now();
      try {
        const r = await generateProgram(prompt, lang, call);
        const failures = runChecks(r.project, e.checks);
        cases.push({ entry: e.id, lang, prompt, valid: true, passed: failures.length === 0, attempts: r.attempts, failures, ms: Date.now() - t0 });
      } catch (err) {
        cases.push({ entry: e.id, lang, prompt, valid: false, passed: false, attempts: 2, failures: [], error: (err as Error).message, ms: Date.now() - t0 });
      }
    }
  }
  const n = Math.max(1, cases.length);
  return { cases, validRate: cases.filter((c) => c.valid).length / n, passRate: cases.filter((c) => c.passed).length / n };
}

export function reportMarkdown(r: EvalReport, label: string): string {
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const lines = [`# AI eval: ${label}`, '', `Valid JSON: ${pct(r.validRate)} · Behaviour checks passed: ${pct(r.passRate)} · Cases: ${r.cases.length}`, '', '| Program | Lang | Valid | Passed | Attempts | First failure |', '|---|---|---|---|---|---|'];
  for (const c of r.cases) {
    const f = c.error ? c.error.slice(0, 80) : c.failures[0] ? `step ${c.failures[0].step}: ${c.failures[0].tag} expected ${c.failures[0].expected}, got ${c.failures[0].got}${c.failures[0].why ? ` (${c.failures[0].why})` : ''}` : '';
    lines.push(`| ${c.entry} | ${c.lang} | ${c.valid ? 'yes' : 'no'} | ${c.passed ? 'yes' : 'no'} | ${c.attempts} | ${f.replace(/\|/g, '/')} |`);
  }
  return lines.join('\n') + '\n';
}
