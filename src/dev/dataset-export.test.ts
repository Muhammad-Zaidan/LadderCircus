// Writes the dataset as chat-format JSONL (system / user / assistant) for fine-tuning or other tools.
// Runs only when DATASET_OUT is set:  DATASET_OUT=dataset npm run dataset:export
import { mkdirSync, writeFileSync } from 'node:fs';
import { EVAL_SET, EXAMPLES, type DatasetEntry } from '../ai/dataset';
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
  const train = rows(EXAMPLES, false), evalRows = rows(EVAL_SET, true);
  writeFileSync(`${dir}/train.jsonl`, train.join('\n') + '\n');
  writeFileSync(`${dir}/eval.jsonl`, evalRows.join('\n') + '\n');
  const stats = { programs: EXAMPLES.length + EVAL_SET.length, trainPrograms: EXAMPLES.length, evalPrograms: EVAL_SET.length, trainRows: train.length, evalRows: evalRows.length };
  writeFileSync(`${dir}/stats.json`, JSON.stringify(stats, null, 2) + '\n');
  console.log(stats);
});
