// Writes the dataset as chat-format JSONL (system / user / assistant) for fine-tuning or other tools.
// Runs only when DATASET_OUT is set:  DATASET_OUT=dataset npm run dataset:export
// Curated programs go to train.jsonl / eval.jsonl; the synthetic set (thousands) is gzipped.
import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { CURATED, SYNTHETIC, type DatasetEntry } from '../ai/dataset';
import { evalPrompt } from '../ai/eval';
import { systemRules } from '../ai/prompt';
import { projectToSpec } from '../ai/spec';
import type { Lang } from '../i18n';

const dir = process.env.DATASET_OUT;
(dir ? it : it.skip)('export dataset as JSONL', () => {
  mkdirSync(dir!, { recursive: true });
  const rows = (entries: DatasetEntry[], withHint: boolean) => entries.flatMap((e) => (['id', 'en'] as Lang[]).flatMap((lang) =>
    e.prompts[lang].map((p) => JSON.stringify({
      id: `${e.id}/${lang}`,
      source: e.source,
      ...(e.origin ? { origin: e.origin } : {}),
      messages: [
        { role: 'system', content: systemRules(lang) },
        { role: 'user', content: withHint ? evalPrompt(e, p, lang) : p },
        { role: 'assistant', content: JSON.stringify(projectToSpec(e.build(lang))) },
      ],
      checks: e.checks,
    }))));
  const split = (xs: DatasetEntry[]) => [xs.filter((e) => !e.holdout), xs.filter((e) => e.holdout)] as const;
  const [ct, ce] = split(CURATED), [st, se] = split(SYNTHETIC);
  const out = { train: rows(ct, false), eval: rows(ce, true), synthTrain: rows(st, false), synthEval: rows(se, true) };
  const text = (xs: string[]) => xs.join('\n') + '\n';
  writeFileSync(`${dir}/train.jsonl`, text(out.train));
  writeFileSync(`${dir}/eval.jsonl`, text(out.eval));
  writeFileSync(`${dir}/synthetic-train.jsonl.gz`, gzipSync(text(out.synthTrain), { level: 9 }));
  writeFileSync(`${dir}/synthetic-eval.jsonl.gz`, gzipSync(text(out.synthEval), { level: 9 }));
  const families: Record<string, number> = {};
  for (const e of SYNTHETIC) { const f = e.id.replace(/^syn-|-\d+$/g, ''); families[f] = (families[f] ?? 0) + 1; }
  const stats = {
    programs: CURATED.length + SYNTHETIC.length,
    curated: { programs: CURATED.length, train: ct.length, eval: ce.length, trainRows: out.train.length, evalRows: out.eval.length,
      bySource: Object.fromEntries(['template', 'handmade', 'imported'].map((s) => [s, CURATED.filter((e) => e.source === s).length])) },
    synthetic: { programs: SYNTHETIC.length, train: st.length, eval: se.length, trainRows: out.synthTrain.length, evalRows: out.synthEval.length, families },
    totalRows: out.train.length + out.eval.length + out.synthTrain.length + out.synthEval.length,
  };
  writeFileSync(`${dir}/stats.json`, JSON.stringify(stats, null, 2) + '\n');
  console.log(stats);
}, 600_000);
