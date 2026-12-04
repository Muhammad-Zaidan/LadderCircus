import { CURATED, DATASET, SYNTHETIC } from '.';
import { specToProject, projectToSpec } from '../spec';
import { runChecks } from './types';

describe('dataset', () => {
  // Curated entries are checked exhaustively; the synthetic set (thousands) is sampled here and verified in full
  // by src/dev/synth-verify.test.ts (SYNTH_FULL=1), which `npm run dataset:export` runs first.
  const SAMPLE = [...CURATED, ...SYNTHETIC.filter((_, i) => i % 25 === 0)];

  it('every entry passes its own behaviour checks in both languages', () => {
    const bad: string[] = [];
    for (const e of SAMPLE) for (const lang of ['id', 'en'] as const) {
      const f = runChecks(e.build(lang), e.checks);
      if (f.length) bad.push(`${e.id}/${lang}: ${JSON.stringify(f.slice(0, 3))}`);
    }
    expect(bad).toEqual([]);
  });

  it('every entry survives the AI JSON round trip and still passes', () => {
    for (const e of SAMPLE) {
      const r = specToProject(JSON.parse(JSON.stringify(projectToSpec(e.build('id')))));
      expect(r.errors, e.id).toEqual([]);
      expect(runChecks(r.project!, e.checks), e.id).toEqual([]);
    }
  });

  it('entries are well formed', () => {
    const ids = new Set<string>();
    for (const e of DATASET) {
      expect(ids.has(e.id), e.id).toBe(false);
      ids.add(e.id);
      expect(e.prompts.id.length + e.prompts.en.length, e.id).toBeGreaterThan(0);
      expect(e.checks.some((c) => c.expect), e.id).toBe(true);
    }
    expect(SYNTHETIC.length).toBeGreaterThan(3000);
  });

  it('synthetic generation is deterministic', async () => {
    const { synthetic } = await import('./synth');
    const sig = (xs: typeof DATASET) => xs.map((e) => e.id + e.prompts.id[0]).join('|');
    expect(sig(synthetic())).toBe(sig(SYNTHETIC));
  });
});
