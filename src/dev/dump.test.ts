// Writes every template × target to EXPORT_DIR, plus simulator traces, for external validation.
// Skipped unless EXPORT_DIR is set.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolveAddresses } from '../core/addressing';
import { TARGETS } from '../core/export';
import { initialState, readBit, scan } from '../core/simulator';
import { TEMPLATES, defaults } from '../templates';
import { HANDMADE } from '../ai/dataset/handmade';
import { IMPORTED } from '../ai/dataset/imported';
import { synthetic } from '../ai/dataset/synth';
import { contact, newTag, parallel, series, uid } from '../core/model';
import type { LogicNode, OutputEl, Project, Tag } from '../core/types';

const dir = process.env.EXPORT_DIR;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/** Random but valid programs, the kind a user can draw in the editor. */
function randomProject(seed: number): Project {
  const r = rng(seed);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const tags: Tag[] = [];
  const mk = (kind: Tag['kind'], n: number) => Array.from({ length: n }, (_, i) => { const t = newTag(kind, `${kind[0].toUpperCase()}${kind.slice(1, 3)}${i}`); if (kind === 'input') t.device = pick(['pushbutton', 'switch']); tags.push(t); return t.id; });
  const ins = mk('input', 5), outs = mk('output', 4), mems = mk('memory', 3), tims = mk('timer', 2), cnts = mk('counter', 1), words = mk('word', 1);
  const bits = [...ins, ...ins, ...outs, ...mems, ...tims, ...cnts];
  const leafN = (): LogicNode => {
    if (r() < 0.08) return { kind: 'compare', id: uid('k'), op: pick(['=', '<>', '>', '>=', '<', '<=']), a: { tag: words[0] }, b: { value: Math.floor(r() * 4) } };
    return contact(pick(bits), pick(['NO', 'NO', 'NO', 'NC', 'NC', 'P', 'N']));
  };
  const node = (d: number): LogicNode => {
    const x = r();
    if (d > 2 || x < 0.5) return leafN();
    if (x < 0.75) return series(...Array.from({ length: 2 + Math.floor(r() * 2) }, () => node(d + 1)));
    return parallel(...Array.from({ length: 2 + Math.floor(r() * 2) }, () => node(d + 1)));
  };
  const usedTimers = new Set<string>(), usedCounters = new Set<string>();
  const rungs = Array.from({ length: 6 + Math.floor(r() * 5) }, () => {
    const logic = series(...Array.from({ length: 1 + Math.floor(r() * 3) }, () => node(0)));
    const outsEl: OutputEl[] = [];
    const n = 1 + Math.floor(r() * 2);
    for (let i = 0; i < n; i++) {
      const y = r();
      const freeT = tims.filter((t) => !usedTimers.has(t)), freeC = cnts.filter((t) => !usedCounters.has(t));
      if (y < 0.15 && freeT.length) { const t = freeT[0]; usedTimers.add(t); outsEl.push({ kind: 'timer', id: uid('o'), tag: t, type: 'TON', presetMs: (1 + Math.floor(r() * 3)) * 1000 }); }
      else if (y < 0.22 && freeC.length) { const t = freeC[0]; usedCounters.add(t); outsEl.push({ kind: 'counter', id: uid('o'), tag: t, type: 'CTU', preset: 2 + Math.floor(r() * 3), reset: pick(ins) }); }
      else if (y < 0.3) outsEl.push({ kind: 'math', id: uid('o'), op: pick(['INC', 'DEC', 'MOV']), a: { value: Math.floor(r() * 3) }, out: words[0] });
      else outsEl.push({ kind: 'coil', id: uid('o'), tag: pick([...outs, ...mems]), mode: pick(['out', 'out', 'set', 'reset']) });
    }
    return { id: uid('r'), title: 'R', logic, outputs: outsEl };
  });
  // a coil may be driven by only one plain OUT (duplicate outputs are a compile warning on every brand)
  const seen = new Set<string>();
  for (const rr of rungs) rr.outputs = rr.outputs.filter((o) => o.kind !== 'coil' || o.mode !== 'out' || (!seen.has(o.tag) && (seen.add(o.tag), true)));
  return { version: 1, name: `fuzz-${seed}`, tags, rungs: rungs.filter((x) => x.outputs.length) };
}

(dir ? it : it.skip)('dump exports and traces', () => {
  const cases = [
    ...TEMPLATES.map((t) => ({ id: t.id, p: t.build(defaults(t), 'en') })),
    ...[...HANDMADE, ...IMPORTED].map((e) => ({ id: `ds-${e.id}`, p: e.build('en') })),
    ...synthetic().filter((_, i) => i % Number(process.env.SYNTH_EVERY ?? 40) === 0).map((e) => ({ id: `ds-${e.id}`, p: e.build('en') })),
    ...Array.from({ length: Number(process.env.FUZZ ?? 40) }, (_, i) => ({ id: `fuzz${String(i).padStart(2, '0')}`, p: randomProject(1000 + i) })),
  ];
  for (const { id, p } of cases) {
    const t = { id };
    for (const target of TARGETS) {
      const d = `${dir}/${target.id}`;
      mkdirSync(d, { recursive: true });
      for (const f of target.run(p, 'en').files) writeFileSync(`${d}/${t.id}--${f.name}`, f.bytes ?? f.content);
    }
    // Trace: random input changes every step, 10 ms scans. A second trace uses the M221 timer rounding
    // (whole seconds), so the .smbp check compares like with like.
    writeTrace(p, `${dir}/traces/${t.id}.json`, t.id);
    const rounded = JSON.parse(JSON.stringify(p)) as typeof p;
    for (const rr of rounded.rungs) for (const o of rr.outputs) if (o.kind === 'timer' && o.presetMs % 1000) o.presetMs = Math.max(1, Math.round(o.presetMs / 1000)) * 1000;
    writeTrace(rounded, `${dir}/traces/${t.id}.m221.json`, t.id);
  }
});

function writeTrace(p: ReturnType<(typeof TEMPLATES)[number]['build']>, file: string, id: string) {
  {
    const t = { id };
    const r = rng(42 + t.id.length);
    const ins = p.tags.filter((x) => x.kind === 'input');
    const watch = p.tags.filter((x) => x.kind === 'output' || x.kind === 'memory');
    const analogs = p.tags.filter((x) => x.kind === 'word' && x.device === 'analog');
    const curW: Record<string, number> = {};
    let s = scan(p, initialState(p), 0);
    const steps: { inputs: Record<string, boolean>; analog: Record<string, number>; outputs: Record<string, boolean>; words: Record<string, number> }[] = [];
    const cur: Record<string, boolean> = {};
    for (let k = 0; k < 400; k++) {
      for (const x of ins) {
        const momentary = (x.device ?? 'pushbutton') === 'pushbutton';
        if (momentary) cur[x.id] = r() < 0.15;
        else if (r() < 0.08) cur[x.id] = !cur[x.id];
      }
      for (const x of analogs) if (r() < 0.3) curW[x.id] = Math.floor(r() * ((x.max ?? 4000) + 1));
      const stepMs = r() < 0.7 ? 50 : 1500;
      for (let ms = 0; ms < stepMs; ms += 10) s = scan(p, { ...s, bits: { ...s.bits, ...cur }, words: { ...s.words, ...curW } }, 10);
      steps.push({
        inputs: Object.fromEntries(ins.map((x) => [x.name, !!cur[x.id]])),
        analog: Object.fromEntries(analogs.map((x) => [x.name, curW[x.id] ?? 0])),
        outputs: Object.fromEntries(watch.map((x) => [x.name, readBit(s, x.id)])),
        words: Object.fromEntries(p.tags.filter((x) => x.kind === 'word' && x.device !== 'analog').map((x) => [x.name, s.words[x.id] ?? 0])),
      });
      (steps[steps.length - 1] as Record<string, unknown>).ms = stepMs;
    }
    const brands = ['omron', 'fx3', 'fx5', 'm221', 'iec'] as const;
    const addr = Object.fromEntries(brands.map((b) => [b, resolveAddresses(p, b)]));
    const tags = p.tags.map((x) => ({ name: x.name, kind: x.kind, addr: Object.fromEntries(brands.map((b) => [b, addr[b][x.id]])) }));
    mkdirSync(`${dir}/traces`, { recursive: true });
    writeFileSync(file, JSON.stringify({ template: t.id, tags, steps }));
  }
}
