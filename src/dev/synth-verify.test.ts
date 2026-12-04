// Full verification of the synthetic dataset (thousands of programs). Runs only with SYNTH_FULL=1:
//   SYNTH_FULL=1 npx vitest run src/dev/synth-verify.test.ts
// Every program must pass its behaviour checks in both languages and survive the AI JSON round trip.
import { SYNTHETIC } from '../ai/dataset';
import { runChecks } from '../ai/dataset/types';
import { projectToSpec, specToProject } from '../ai/spec';

(process.env.SYNTH_FULL ? it : it.skip)('every synthetic program passes its checks and the JSON round trip', () => {
  const t0 = Date.now();
  const bad: string[] = [];
  const fam = new Map<string, number>();
  for (const e of SYNTHETIC) {
    const f = e.id.replace(/-\d+$/, '');
    fam.set(f, (fam.get(f) ?? 0) + 1);
    const p = e.build('id');
    const fails = runChecks(p, e.checks);
    if (fails.length) { bad.push(`${e.id}: ${JSON.stringify(fails.slice(0, 2))}`); continue; }
    const r = specToProject(JSON.parse(JSON.stringify(projectToSpec(e.build('en')))));
    if (r.errors.length) { bad.push(`${e.id} spec: ${r.errors.slice(0, 2).join('; ')}`); continue; }
    const f2 = runChecks(r.project!, e.checks);
    if (f2.length) bad.push(`${e.id} roundtrip: ${JSON.stringify(f2.slice(0, 2))}`);
  }
  console.log(`${SYNTHETIC.length} programs in ${((Date.now() - t0) / 1000).toFixed(1)} s`, Object.fromEntries(fam), `failures: ${bad.length}`);
  if (bad.length) console.log(bad.slice(0, 40).join('\n'));
  expect(bad.length).toBe(0);
}, 3_600_000);
