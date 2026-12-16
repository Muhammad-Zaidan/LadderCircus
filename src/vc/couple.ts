/**
 * Signal coupling between a program and a plant model, like the I/O mapping of a virtual-commissioning rig:
 * every plant signal is wired to one tag, sensors can be NC (inverted), and faults can be injected on the wire.
 */
import { readBit, type SimState } from '../core/simulator';
import type { Project, Tag } from '../core/types';
import type { PlantIO } from '../viz/plants';
import { SPECS, SPEC_BY_ID } from './specs';
import type { Fault, PlantLink, PlantSpec, Signal } from './types';

export interface Coupling {
  spec: PlantSpec;
  /** signal name → tag id */
  bind: Record<string, string>;
  invert: Set<string>;
  /** analog signals: engineering value at the tag's full scale */
  range: Record<string, number>;
  faults: Fault[];
  /** required signals that are not wired */
  missing: string[];
}

/** Which tags may carry a signal. */
export function compatible(sig: Signal, t: Tag): boolean {
  if (sig.role === 'actuator') return t.kind === 'output' || t.kind === 'memory';
  if (sig.kind === 'word') return t.kind === 'word' && t.device === 'analog';
  return t.kind === 'input';
}

function score(sig: Signal, t: Tag): number {
  if (!compatible(sig, t)) return -1;
  const name = t.name.toUpperCase();
  let s = 0;
  if (name === sig.name) s += 100;
  else if (sig.alias?.test(name)) s += 60;
  if (sig.hint && t.comment && sig.hint.test(t.comment)) s += 45;
  // an analog input is very likely the one analog signal of a plant
  if (sig.kind === 'word') s += 40;
  // operator buttons are push buttons or selector switches, sensors rarely push buttons
  if (sig.role === 'sensor' && sig.kind !== 'word' && t.device === 'pushbutton') s -= 15;
  if (sig.role === 'operator' && t.device === 'sensor') s -= 15;
  return s;
}

const MIN_SCORE = 40;

/** Best guess wiring: highest-scoring pairs first, every tag used once. */
export function autoBind(p: Project, spec: PlantSpec): { bind: Record<string, string>; missing: string[]; score: number } {
  const pairs: { sig: Signal; tag: Tag; s: number }[] = [];
  for (const sig of spec.signals) for (const t of p.tags) {
    const s = score(sig, t);
    if (s >= MIN_SCORE) pairs.push({ sig, tag: t, s });
  }
  pairs.sort((a, b) => b.s - a.s);
  const bind: Record<string, string> = {};
  const used = new Set<string>();
  let total = 0;
  for (const { sig, tag, s } of pairs) {
    if (bind[sig.name] || used.has(tag.id)) continue;
    bind[sig.name] = tag.id;
    used.add(tag.id);
    total += s;
  }
  const missing = spec.signals.filter((s) => !s.optional && !bind[s.name]).map((s) => s.name);
  return { bind, missing, score: total };
}

/** The plant that fits a program best, if any fits completely. */
export function suggestPlant(p: Project): { spec: PlantSpec; bind: Record<string, string> } | null {
  if (p.templateId && SPEC_BY_ID[p.templateId]) {
    const r = autoBind(p, SPEC_BY_ID[p.templateId]);
    if (!r.missing.length) return { spec: SPEC_BY_ID[p.templateId], bind: r.bind };
  }
  let best: { spec: PlantSpec; bind: Record<string, string>; score: number } | null = null;
  for (const spec of SPECS) {
    const r = autoBind(p, spec);
    if (r.missing.length) continue;
    // prefer the plant whose signals are explained best, then the larger plant
    const norm = r.score / spec.signals.length + Object.keys(r.bind).length;
    if (!best || norm > best.score) best = { spec, bind: r.bind, score: norm };
  }
  return best && { spec: best.spec, bind: best.bind };
}

/**
 * The plant coupled to a program in the simulator: the project's own link if it has one
 * ('none' switches it off), otherwise the template's plant when its tags are all still there.
 */
export function activeCoupling(p: Project, faults: Fault[] = []): Coupling | null {
  const link = p.plant;
  if (link) {
    const spec = SPEC_BY_ID[link.id];
    if (!spec) return null;
    const ids = new Set(p.tags.map((t) => t.id));
    const bind: Record<string, string> = {};
    for (const [k, v] of Object.entries(link.bind)) if (ids.has(v) && spec.signals.some((s) => s.name === k)) bind[k] = v;
    const missing = spec.signals.filter((s) => !s.optional && !bind[s.name]).map((s) => s.name);
    return { spec, bind, invert: new Set(link.invert ?? []), range: { ...rangesFromComments(p, spec, bind), ...link.range }, faults, missing };
  }
  if (p.templateId && SPEC_BY_ID[p.templateId]) {
    const spec = SPEC_BY_ID[p.templateId];
    // templates keep the plant's own signal names; require all of them so a renamed tag never gets a surprise driver
    const byName = new Map(p.tags.map((t) => [t.name, t.id]));
    if (!spec.plant.drives.every((d) => byName.has(d))) return null;
    const { bind, missing } = autoBind(p, spec);
    for (const s of spec.signals) if (byName.has(s.name) && compatible(s, p.tags.find((t) => t.name === s.name)!)) bind[s.name] = byName.get(s.name)!;
    return { spec, bind, invert: new Set(), range: rangesFromComments(p, spec, bind), faults, missing };
  }
  return null;
}

/**
 * Engineering range of analog tags read from their comments ("0–4000 = 0–150 °C", "level 0–100 %"),
 * the way a commissioning engineer reads the I/O list. Falls back to the plant's own range.
 */
export function rangesFromComments(p: Project, spec: PlantSpec, bind: Record<string, string>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const sig of spec.signals) {
    if (sig.kind !== 'word' || !bind[sig.name]) continue;
    const c = p.tags.find((t) => t.id === bind[sig.name])?.comment ?? '';
    const re = /0\s*[–\-]\s*(\d+(?:[.,]\d+)?)\s*(°\s*C|%|bar)/gi;
    let m: RegExpExecArray | null, last: number | undefined;
    while ((m = re.exec(c))) last = Number(m[1].replace(',', '.'));
    if (last && last > 0) out[sig.name] = last;
  }
  return out;
}

export const linkOf = (c: Pick<Coupling, 'spec' | 'bind' | 'invert'> & { range?: Record<string, number> }): PlantLink => ({
  id: c.spec.id, bind: { ...c.bind },
  ...(c.invert.size ? { invert: [...c.invert] } : {}),
  ...(c.range && Object.keys(c.range).length ? { range: { ...c.range } } : {}),
});

const faultOf = (c: Coupling, sig: string) => c.faults.find((f) => f.sig === sig)?.mode;

/** PLC commands as the plant sees them: a 'dead' actuator never moves, whatever the PLC says. */
export function couplingIO(c: Coupling, s: SimState): PlantIO {
  return {
    out: (n) => { const id = c.bind[n]; return !!id && faultOf(c, n) !== 'dead' && readBit(s, id); },
    input: (n) => { const id = c.bind[n]; return !!id && !!s.bits[id]; },
  };
}

/** The raw PLC command of an actuator signal (used by invariants, before faults). */
export const commandOf = (c: Coupling, s: SimState) => (n: string) => { const id = c.bind[n]; return !!id && readBit(s, id); };

/** Sensor values as the PLC reads them, keyed by tag id: NC inversion, scaling and stuck faults applied. */
export function couplingSensors(p: Project, c: Coupling, ps: unknown): { bits: Record<string, boolean>; words: Record<string, number> } {
  const raw = c.spec.plant.sensors(ps as never);
  const bits: Record<string, boolean> = {}, words: Record<string, number> = {};
  for (const sig of c.spec.signals) {
    if (sig.role !== 'sensor') continue;
    const id = c.bind[sig.name];
    if (!id) continue;
    const f = faultOf(c, sig.name);
    if (sig.kind === 'word') {
      const tag = p.tags.find((t) => t.id === id);
      const full = sig.full ?? 4000, max = tag?.max ?? full;
      // plant fraction → engineering value → the tag's raw scale
      const eng = ((raw.words[sig.name] ?? 0) / full) * (sig.range ?? 1);
      const span = c.range[sig.name] ?? sig.range ?? 1;
      const v = Math.max(0, Math.min(max, Math.round((eng / span) * max)));
      words[id] = f === 'stuck0' ? 0 : f === 'stuck1' ? max : v;
    } else {
      const v = !!raw.bits[sig.name] !== c.invert.has(sig.name);
      bits[id] = f === 'stuck0' ? false : f === 'stuck1' ? true : v;
    }
  }
  return { bits, words };
}

/** Tag ids the plant drives (shown as automatic in the simulator panel). */
export const drivenTags = (c: Coupling | null) => new Set(c ? c.spec.signals.filter((s) => s.role === 'sensor' && c.bind[s.name]).map((s) => c.bind[s.name]) : []);
