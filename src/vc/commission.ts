/**
 * Headless commissioning run: program + plant model + operator script on simulation time,
 * with invariants watched every scan. A fault matrix repeats the run with one injected fault each.
 */
import { initialState, scan, type SimState } from '../core/simulator';
import type { Project } from '../core/types';
import { commandOf, couplingIO, couplingSensors, type Coupling } from './couple';
import type { Check, Fault, FaultMode, Kpi, RunSummary, Txt, Violation } from './types';

const DT = 10;
const PRESS_MS = 300;

export interface RunResult extends RunSummary {
  checks: Check[];
  kpis: Kpi[];
  /** no safety or process violation and every check passed */
  pass: boolean;
  safe: boolean;
  /** operator actions that were played (skipped ones were not wired) */
  played: { at: number; say?: Txt; sig: string }[];
}

export function runCommissioning(p: Project, c: Coupling, faults: Fault[] = [], durMs = c.spec.durMs): RunResult {
  const cc: Coupling = { ...c, faults };
  const spec = c.spec;
  const tags = new Map(p.tags.map((t) => [t.id, t]));
  const actuators = spec.signals.filter((s) => s.role === 'actuator').map((s) => s.name);

  // operator timeline → input changes by tag id
  type Ev = { t: number; id: string; v: boolean };
  const evs: Ev[] = [];
  const played: RunResult['played'] = [];
  for (const st of spec.script) {
    const id = c.bind[st.sig];
    if (!id) continue;
    played.push({ at: st.at, say: st.say, sig: st.sig });
    const pb = (tags.get(id)?.device ?? 'pushbutton') === 'pushbutton';
    // a press on a selector switch or sensor-type input keeps it on
    if (pb && (st.act === 'press' || st.act === 'engage')) evs.push({ t: st.at, id, v: true }, { t: st.at + PRESS_MS, id, v: false });
    else evs.push({ t: st.at, id, v: st.act !== 'release' });
  }
  evs.sort((a, b) => a.t - b.t);

  const user: Record<string, boolean> = {};
  let ps: any = spec.plant.init();
  let prevPs: any = undefined;
  const apply = (st: SimState): SimState => {
    const o = couplingSensors(p, cc, ps);
    return { ...st, bits: { ...st.bits, ...user, ...o.bits }, words: { ...st.words, ...o.words } };
  };
  let s = scan(p, apply(initialState(p)), 0);

  const starts: Record<string, number> = {}, onMs: Record<string, number> = {};
  const prevCmd: Record<string, boolean> = {};
  const min: Record<string, number> = {}, max: Record<string, number> = {};
  const warm = durMs / 4;
  const violations: Violation[] = [];
  const since: Record<string, number> = {};
  const open: Record<string, Violation | undefined> = {};

  let k = 0;
  for (let t = DT; t <= durMs; t += DT) {
    while (k < evs.length && evs[k].t <= t) { user[evs[k].id] = evs[k].v; k++; }
    prevPs = ps;
    ps = spec.plant.step(ps, DT / 1000, couplingIO(cc, s));
    s = scan(p, apply(s), DT);
    const cmd = commandOf(cc, s);

    for (const a of actuators) {
      const on = cmd(a);
      if (on && !prevCmd[a]) starts[a] = (starts[a] ?? 0) + 1;
      if (on) onMs[a] = (onMs[a] ?? 0) + DT;
      prevCmd[a] = on;
    }
    if (t >= warm) for (const [f, v] of Object.entries(ps)) {
      if (typeof v !== 'number') continue;
      if (!(f in min) || v < min[f]) min[f] = v;
      if (!(f in max) || v > max[f]) max[f] = v;
    }
    for (const inv of spec.invariants) {
      if (inv.bad(ps, cmd, prevPs)) {
        since[inv.id] ??= t;
        const held = t - since[inv.id] + DT;
        if (held >= (inv.holdMs ?? 0)) {
          if (!open[inv.id]) { open[inv.id] = { inv: inv.id, t: since[inv.id], ms: 0 }; violations.push(open[inv.id]!); }
          open[inv.id]!.ms = held;
        }
      } else { delete since[inv.id]; open[inv.id] = undefined; }
    }
  }

  const sum: RunSummary = { durMs, starts, onMs, ps, min, max, violations };
  const checks = spec.checks(sum);
  const sev = new Map(spec.invariants.map((i) => [i.id, i.severity]));
  const safe = !violations.some((v) => sev.get(v.inv) === 'safety');
  return { ...sum, checks, kpis: spec.kpis(sum), safe, pass: safe && violations.length === 0 && checks.every((x) => x.ok), played };
}

/** Faults worth injecting for a coupling: each wired sensor stuck low/high, each wired actuator dead. */
export function faultList(c: Coupling): Fault[] {
  const out: Fault[] = [];
  for (const s of c.spec.signals) {
    if (!c.bind[s.name]) continue;
    if (s.role === 'sensor') out.push({ sig: s.name, mode: 'stuck0' }, { sig: s.name, mode: 'stuck1' });
    if (s.role === 'actuator') out.push({ sig: s.name, mode: 'dead' });
  }
  return out;
}

export type Verdict = 'ok' | 'degraded' | 'unsafe';
export interface FaultResult { fault: Fault; verdict: Verdict; run: RunResult }

export const verdictOf = (r: RunResult): Verdict => (!r.safe ? 'unsafe' : r.pass ? 'ok' : 'degraded');

export interface Report {
  base: RunResult;
  faults: FaultResult[];
  /** faults that stay safe, out of all injected */
  robust: { safe: number; total: number };
}

/** Full acceptance test plus fault matrix. Yields between runs so a UI stays responsive. */
export async function commission(p: Project, c: Coupling, onProgress?: (done: number, total: number) => void): Promise<Report> {
  const list = faultList(c);
  const total = list.length + 1;
  const tick = () => new Promise<void>((r) => setTimeout(r, 0));
  const base = runCommissioning(p, c);
  onProgress?.(1, total);
  const faults: FaultResult[] = [];
  for (const [i, f] of list.entries()) {
    await tick();
    const run = runCommissioning(p, c, [f]);
    faults.push({ fault: f, verdict: verdictOf(run), run });
    onProgress?.(i + 2, total);
  }
  return { base, faults, robust: { safe: faults.filter((f) => f.verdict !== 'unsafe').length, total: faults.length } };
}

export const FAULT_TEXT: Record<FaultMode, Txt> = {
  stuck0: { id: 'macet OFF / kabel putus', en: 'stuck OFF / wire break' },
  stuck1: { id: 'macet ON / hubung singkat', en: 'stuck ON / short circuit' },
  dead: { id: 'aktuator mati (tidak merespons)', en: 'actuator dead (no response)' },
};
