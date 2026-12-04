import { initialState, readBit, scan } from '../core/simulator';
import type { Project } from '../core/types';
import { TEMPLATES, defaults } from '../templates';
import { generateProgram, type ChatTurn } from './generate';
import { systemPrompt } from './prompt';
import { extractJson, projectToSpec, specToProject } from './spec';

/** Run both projects with the same input pattern and compare every output/memory bit. */
function sameBehaviour(a: Project, b: Project) {
  const byName = (p: Project) => new Map(p.tags.map((t) => [t.name, t.id]));
  const na = byName(a), nb = byName(b);
  let sa = scan(a, initialState(a), 0), sb = scan(b, initialState(b), 0);
  const ins = a.tags.filter((t) => t.kind === 'input').map((t) => t.name);
  const outs = a.tags.filter((t) => t.kind === 'output' || t.kind === 'memory').map((t) => t.name);
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let step = 0; step < 150; step++) {
    const set: Record<string, boolean> = {};
    for (const n of ins) set[n] = rnd() < 0.2;
    for (let k = 0; k < 20; k++) {
      sa = scan(a, { ...sa, bits: { ...sa.bits, ...Object.fromEntries(ins.map((n) => [na.get(n)!, set[n]])) } }, 50);
      sb = scan(b, { ...sb, bits: { ...sb.bits, ...Object.fromEntries(ins.map((n) => [nb.get(n)!, set[n]])) } }, 50);
    }
    for (const n of outs) expect([step, n, readBit(sb, nb.get(n)!)]).toEqual([step, n, readBit(sa, na.get(n)!)]);
  }
}

describe('LadderSpec', () => {
  it('round-trips every template without changing behaviour', () => {
    for (const t of TEMPLATES) {
      const p = t.build(defaults(t), 'en');
      const r = specToProject(JSON.parse(JSON.stringify(projectToSpec(p))));
      expect(r.errors).toEqual([]);
      sameBehaviour(p, r.project!);
    }
  });

  it('reports mistakes a model typically makes', () => {
    const r = specToProject({
      tags: [{ name: 'START', kind: 'input' }, { name: 'KM1', kind: 'output' }, { name: 'T1', kind: 'timer' }],
      rungs: [
        { logic: { no: 'START', nc: 'STOP' }, outputs: [{ coil: 'KM1' }] },
        { logic: { no: 'KM1' }, outputs: [{ coil: 'START' }] },
        { logic: { and: [] }, outputs: [{ timer: 'T1', seconds: -2 }] },
        { logic: { no: 'KM1' }, outputs: [{ coil: 'KM1' }] },
      ],
    });
    expect(r.project).toBeNull();
    const all = r.errors.join('\n');
    expect(all).toMatch(/exactly one key/);
    expect(all).toMatch(/START is a input/);
    expect(all).toMatch(/seconds/);
    expect(all).toMatch(/KM1 is driven by 2 rungs/);
  });

  it('accepts undeclared tags with a warning and normalises names', () => {
    const r = specToProject({ rungs: [{ logic: { or: [{ no: 'start btn' }, { no: 'km 1' }] }, outputs: [{ coil: 'km 1' }] }] });
    expect(r.errors).toEqual([]);
    expect(r.project!.tags.map((t) => t.name).sort()).toEqual(['KM_1', 'START_BTN']);
    expect(r.warnings.length).toBeGreaterThan(0);
  });

  it('extracts JSON from fenced or chatty replies', () => {
    expect(extractJson('Here you go:\n```json\n{"rungs":[]}\n```')).toEqual({ rungs: [] });
    expect(extractJson('{"a":1} trailing')).toEqual({ a: 1 });
    expect(() => extractJson('no json here')).toThrow();
  });

  it('system prompt carries the schema and verified examples', () => {
    const s = systemPrompt('id');
    expect(s).toContain('"rungs"');
    expect(s).toContain('KM_STAR');
    expect(s).toContain('Bahasa Indonesia');
  });
});

describe('generateProgram', () => {
  const good = JSON.stringify({
    name: 'DOL', tags: [{ name: 'START', kind: 'input' }, { name: 'STOP', kind: 'input' }, { name: 'KM1', kind: 'output' }],
    rungs: [{ title: 'Run', logic: { and: [{ or: [{ no: 'START' }, { no: 'KM1' }] }, { nc: 'STOP' }] }, outputs: [{ coil: 'KM1' }] }],
  });

  it('repairs once using the validator errors', async () => {
    const seen: ChatTurn[][] = [];
    const replies = ['```json\n{"rungs":[{"logic":{"no":"START","nc":"STOP"},"outputs":[{"coil":"KM1"}]}]}\n```', good];
    const call = async (_s: string, turns: ChatTurn[]) => { seen.push(turns.map((t) => ({ ...t }))); return replies.shift()!; };
    const r = await generateProgram('motor start stop', 'en', call);
    expect(r.attempts).toBe(2);
    expect(r.project.rungs).toHaveLength(1);
    expect(seen[1].at(-1)!.text).toMatch(/exactly one key/);
  });

  it('gives up with the errors after two bad replies', async () => {
    const call = async () => '{"rungs":"nope"}';
    await expect(generateProgram('x', 'en', call)).rejects.toThrow(/rungs/);
  });

  it('sends the current program when modifying', async () => {
    const t = TEMPLATES[0];
    let sent = '';
    const call = async (_s: string, turns: ChatTurn[]) => { sent = turns[0].text; return good; };
    await generateProgram('add a lamp', 'en', call, t.build(defaults(t), 'en'));
    expect(sent).toContain('current program');
    expect(sent).toContain('"KM1"');
  });
});
