import { readFileSync } from 'node:fs';
import { TARGETS } from '../export';
import { initialState, readBit, scan } from '../simulator';
import type { Project } from '../types';
import { TEMPLATES, defaults } from '../../templates';
import { HANDMADE } from '../../ai/dataset/handmade';
import { runChecks } from '../../ai/dataset/types';
import { importPlcopen, parseTime } from './plcopen';

const plcopen = TARGETS.find((t) => t.id === 'plcopen')!;
const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

function sameBehaviour(a: Project, b: Project) {
  const byName = (p: Project) => new Map(p.tags.map((t) => [t.name.toUpperCase(), t.id]));
  const na = byName(a), nb = byName(b);
  let sa = scan(a, initialState(a), 0), sb = scan(b, initialState(b), 0);
  const ins = a.tags.filter((t) => t.kind === 'input').map((t) => t.name.toUpperCase());
  const outs = a.tags.filter((t) => t.kind === 'output').map((t) => t.name.toUpperCase());
  let seed = 3;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let step = 0; step < 120; step++) {
    const set = Object.fromEntries(ins.map((n) => [n, rnd() < 0.25]));
    for (let k = 0; k < 10; k++) {
      sa = scan(a, { ...sa, bits: { ...sa.bits, ...Object.fromEntries(ins.map((n) => [na.get(n)!, set[n]])) } }, 50);
      sb = scan(b, { ...sb, bits: { ...sb.bits, ...Object.fromEntries(ins.filter((n) => nb.has(n)).map((n) => [nb.get(n)!, set[n]])) } }, 50);
    }
    for (const n of outs) expect([step, n, nb.has(n) ? readBit(sb, nb.get(n)!) : 'missing']).toEqual([step, n, readBit(sa, na.get(n)!)]);
  }
}

describe('PLCopen ladder import', () => {
  it('parses IEC durations', () => {
    expect(parseTime('T#5s')).toBe(5000);
    expect(parseTime('T#1m30s')).toBe(90000);
    expect(parseTime('TIME#250ms')).toBe(250);
    expect(parseTime('T#1.5s')).toBe(1500);
  });

  it('round-trips every exportable template through our own PLCopen export', () => {
    let n = 0;
    for (const t of TEMPLATES) {
      const p = t.build(defaults(t), 'en');
      const xml = plcopen.run(p, 'en').files[0].content;
      if (!xml.includes('<LD>')) continue;
      const r = importPlcopen(xml);
      expect(r.errors, t.id).toEqual([]);
      sameBehaviour(p, r.project!);
      n++;
    }
    expect(n).toBeGreaterThanOrEqual(12);
  });

  it('round-trips the handmade dataset programs and they still pass their checks', () => {
    for (const e of HANDMADE) {
      const xml = plcopen.run(e.build('en'), 'en').files[0].content;
      if (!xml.includes('<LD>')) continue;
      const r = importPlcopen(xml);
      expect(r.errors, e.id).toEqual([]);
      expect(runChecks(r.project!, e.checks), e.id).toEqual([]);
    }
  });

  it('imports real OpenPLC files with shared power rails', () => {
    const r = importPlcopen(fixture('openplc-xor-xnor.xml'));
    expect(r.errors).toEqual([]);
    const p = r.project!;
    const id = (n: string) => p.tags.find((t) => t.name === n)!.id;
    expect(p.tags.filter((t) => t.kind === 'input').length).toBeGreaterThanOrEqual(2);
    // XOR output follows the truth table of its two inputs
    const truth: boolean[] = [];
    for (const [a, b] of [[false, false], [true, false], [false, true], [true, true]]) {
      let s = scan(p, initialState(p), 0);
      s = scan(p, { ...s, bits: { ...s.bits, [id('INPUT_0')]: a, [id('INPUT_1')]: b } }, 10);
      truth.push(readBit(s, id('OUTPUT_0')));
    }
    expect(truth).toEqual([false, true, true, false]);
  });

  it('imports an OpenPLC program with timers', () => {
    const r = importPlcopen(fixture('openplc-blink.xml'));
    expect(r.errors).toEqual([]);
    expect(r.project!.rungs.some((x) => x.outputs.some((o) => o.kind === 'timer'))).toBe(true);
  });

  it('reports files without a ladder body', () => {
    expect(importPlcopen('<project><types><pous><pou name="x"><body><ST/></body></pou></pous></types></project>').errors[0]).toMatch(/Ladder/);
    expect(importPlcopen('not xml <').errors.length).toBe(1);
  });
});
