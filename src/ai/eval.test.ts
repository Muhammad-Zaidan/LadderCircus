import { EVAL_SET } from './dataset';
import { runEval } from './eval';
import { projectToSpec } from './spec';

describe('eval harness', () => {
  it('scores a perfect "oracle" model at 100 %', async () => {
    // returns the reference program of whichever eval entry the request belongs to
    const oracle = async (_s: string, turns: { text: string }[]) => {
      const e = EVAL_SET.find((x) => [...x.prompts.id, ...x.prompts.en].some((p) => turns[0].text.includes(p)))!;
      return JSON.stringify(projectToSpec(e.build('id')));
    };
    const r = await runEval(oracle);
    expect(r.cases.length).toBeGreaterThan(5);
    expect(r.passRate).toBe(1);
  });

  it('scores a model that ignores the request at 0 %', async () => {
    const dumb = async () => JSON.stringify({ tags: [{ name: 'X', kind: 'input' }, { name: 'Y', kind: 'output' }], rungs: [{ logic: { no: 'X' }, outputs: [{ coil: 'Y' }] }] });
    const r = await runEval(dumb);
    expect(r.validRate).toBe(1);
    expect(r.passRate).toBe(0);
  });
});
