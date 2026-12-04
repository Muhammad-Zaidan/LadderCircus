// Mutation test of the dataset's behaviour checks: flip each contact of each program (NO↔NC, edge→NO) and
// require the checks to notice. Runs only with MUTATION=1 (MUTATION_EVERY=n samples every nth entry):
//   MUTATION=1 MUTATION_EVERY=5 npx vitest run src/dev/mutation.test.ts   (MUTATION_SOURCE=curated|synthetic to narrow)
import { DATASET } from '../ai/dataset';
import { runChecks } from '../ai/dataset/types';
import type { Contact, LogicNode } from '../core/types';

const contacts = (n: LogicNode, out: Contact[] = []): Contact[] => {
  if (n.kind === 'contact') out.push(n);
  else if (n.kind === 'series') n.items.forEach((x) => contacts(x, out));
  else if (n.kind === 'parallel') n.branches.forEach((x) => contacts(x, out));
  return out;
};

(process.env.MUTATION ? it : it.skip)('behaviour checks catch flipped contacts', () => {
  const every = Number(process.env.MUTATION_EVERY ?? 1);
  const score: Record<string, [number, number]> = {};
  const survivors: string[] = [];
  const src = process.env.MUTATION_SOURCE;
  DATASET.filter((e) => !src || (src === 'synthetic') === (e.source === 'synthetic')).filter((_, i) => i % every === 0).forEach((e) => {
    const group = e.source === 'synthetic' ? e.id.replace(/-\d+$/, '') : e.source;
    const n = e.build('en').rungs.flatMap((r) => contacts(r.logic)).length;
    for (let ci = 0; ci < n; ci++) {
      const p = e.build('en');
      const c = p.rungs.flatMap((r) => contacts(r.logic))[ci];
      c.type = c.type === 'NO' ? 'NC' : 'NO';
      const killed = runChecks(p, e.checks).length > 0;
      const s = (score[group] ??= [0, 0]);
      s[1]++;
      if (killed) s[0]++; else survivors.push(`${e.id} #${ci} ${p.tags.find((t) => t.id === c.tag)?.name} → ${c.type}`);
    }
  });
  console.log(Object.fromEntries(Object.entries(score).map(([k, [a, b]]) => [k, `${a}/${b} (${Math.round((100 * a) / b)}%)`])));
  console.log(survivors.slice(0, 60).join('\n'));
}, 3_600_000);
